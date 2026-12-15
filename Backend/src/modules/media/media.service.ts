import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  Optional,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import mongoose, { Connection, Model, Types } from 'mongoose';
import * as crypto from 'crypto';
import {
  AudioAsset,
  AudioAssetDocument,
  AudioAssetStatus,
  AudioStorageDriver,
} from 'src/database/schemas/audio-asset.schema';
import {
  ImageAsset,
  ImageAssetDocument,
  ImageAssetStatus,
  ImageStorageDriver,
} from 'src/database/schemas/image-asset.schema';
import {
  AudioUploadCompleteDto,
  AudioUploadIntentDto,
  ImageUploadCompleteDto,
  ImageUploadIntentDto,
} from './dto/media.dto';
import { S3StorageService } from './s3-storage.service';
import { UserDocument } from 'src/database/schemas/user.schema';
import { hasRole, isAdminActor } from 'src/common/utils/role.util';
import { isBeforeOpening } from 'src/common/utils/assignment-window';
import { Assignment, AssignmentDocument } from 'src/database/schemas/assignment.schema';
import {
  DictationExercise,
  DictationExerciseDocument,
} from 'src/database/schemas/dictation-exercise.schema';
import {
  AssignmentStatus,
  ExamTestStatus,
  ExerciseStatus,
  StudentAssignmentStatus,
  UserRole,
} from 'src/database/schemas/enums';
import { ExamAttempt, ExamAttemptDocument } from 'src/database/schemas/exam-attempt.schema';
import { ExamTest, ExamTestDocument } from 'src/database/schemas/exam-test.schema';
import { Exercise, ExerciseDocument } from 'src/database/schemas/exercise.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import { extractObjectId } from 'src/modules/exam-tests/mappers/exam-test.mapper';
import * as fs from 'fs';
import * as path from 'path';

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_DEV_SIGNING_SECRET = 'dev-media-signing-secret-fallback-32chars';

function hasValidAudioMagicBytes(chunk: Buffer): boolean {
  if (chunk.length >= 3 && chunk[0] === 0x49 && chunk[1] === 0x44 && chunk[2] === 0x33) {
    return true; // ID3
  }
  if (chunk.length >= 2 && chunk[0] === 0xff && (chunk[1] & 0xe0) === 0xe0) {
    return true; // MPEG ADTS / MP3 frame sync
  }
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x52 &&
    chunk[1] === 0x49 &&
    chunk[2] === 0x46 &&
    chunk[3] === 0x46
  ) {
    return true; // RIFF (WAV)
  }
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x66 &&
    chunk[1] === 0x4c &&
    chunk[2] === 0x61 &&
    chunk[3] === 0x43
  ) {
    return true; // fLaC
  }
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x4f &&
    chunk[1] === 0x67 &&
    chunk[2] === 0x67 &&
    chunk[3] === 0x53
  ) {
    return true; // OggS
  }
  if (
    chunk.length >= 8 &&
    chunk[4] === 0x66 &&
    chunk[5] === 0x74 &&
    chunk[6] === 0x79 &&
    chunk[7] === 0x70
  ) {
    return true; // ftyp at offset 4 (MP4/M4A)
  }
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x1a &&
    chunk[1] === 0x45 &&
    chunk[2] === 0xdf &&
    chunk[3] === 0xa3
  ) {
    return true; // EBML (WebM)
  }
  return false;
}

function hasValidImageMagicBytes(chunk: Buffer): boolean {
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x89 &&
    chunk[1] === 0x50 &&
    chunk[2] === 0x4e &&
    chunk[3] === 0x47
  ) {
    return true; // PNG
  }
  if (chunk.length >= 3 && chunk[0] === 0xff && chunk[1] === 0xd8 && chunk[2] === 0xff) {
    return true; // JPEG
  }
  if (
    chunk.length >= 4 &&
    chunk[0] === 0x47 &&
    chunk[1] === 0x49 &&
    chunk[2] === 0x46 &&
    chunk[3] === 0x38
  ) {
    return true; // GIF87a / GIF89a
  }
  if (
    chunk.length >= 12 &&
    chunk[0] === 0x52 &&
    chunk[1] === 0x49 &&
    chunk[2] === 0x46 &&
    chunk[3] === 0x46 &&
    chunk[8] === 0x57 &&
    chunk[9] === 0x45 &&
    chunk[10] === 0x42 &&
    chunk[11] === 0x50
  ) {
    return true; // RIFF....WEBP
  }
  return false;
}

function getMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.webm')) return 'audio/webm';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectModel(AudioAsset.name)
    private readonly audioAssetModel: Model<AudioAssetDocument>,
    @InjectConnection()
    private readonly connection: Connection,
    @Optional()
    @InjectModel(ImageAsset.name)
    private readonly imageAssetModel?: Model<ImageAssetDocument>,
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly s3StorageService?: S3StorageService,
    @Optional()
    @InjectModel(DictationExercise.name)
    private readonly dictationExerciseModel?: Model<DictationExerciseDocument>,
    @Optional()
    @InjectModel(ExamTest.name)
    private readonly examTestModel?: Model<ExamTestDocument>,
    @Optional()
    @InjectModel(ExamAttempt.name)
    private readonly examAttemptModel?: Model<ExamAttemptDocument>,
    @Optional()
    @InjectModel(Exercise.name)
    private readonly exerciseModel?: Model<ExerciseDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private readonly assignmentModel?: Model<AssignmentDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private readonly studentAssignmentModel?: Model<StudentAssignmentDocument>,
  ) {}

  private async execModelQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    const sel = typeof query.lean === 'function' ? query.lean() : query;
    return typeof sel?.exec === 'function' ? await sel.exec() : await sel;
  }

  /**
   * R6: Enforces strict playback authorization on AudioAsset resources.
   * Grants access ONLY to:
   *  1. Admin actors
   *  2. The uploading owner teacher (`asset.uploadedBy`)
   *  3. Content owners or authorized learners on PUBLISHED / active assigned Listening,
   *     Dictation, Exercise, or ExamAttempt resources referencing this audio asset.
   * Denies by default whenever ownership or published/authorized usage cannot be verified.
   */
  private async assertCanAccessAudioPlayback(params: {
    actor: UserDocument | undefined;
    assetId?: Types.ObjectId | string;
    objectKey?: string;
    uploadedBy?: Types.ObjectId | string;
  }): Promise<void> {
    const { actor, assetId, objectKey, uploadedBy } = params;
    if (!actor || !actor._id) {
      throw new ForbiddenException('Authentication is required to access audio playback.');
    }
    if (isAdminActor(actor)) {
      return;
    }

    const actorIdStr = extractObjectId(actor._id);
    if (!actorIdStr) {
      throw new ForbiddenException('Invalid user identity for audio playback.');
    }

    if (uploadedBy && extractObjectId(uploadedBy) === actorIdStr) {
      return;
    }

    const actorObjId = Types.ObjectId.isValid(actorIdStr)
      ? new Types.ObjectId(actorIdStr)
      : actor._id;
    const assetIdStr = assetId ? extractObjectId(assetId) : '';
    const assetObjId =
      assetIdStr && Types.ObjectId.isValid(assetIdStr)
        ? new Types.ObjectId(assetIdStr)
        : undefined;

    // 1. Check DictationExercise (live PUBLISHED audio for learners; live or draft for exercise creator)
    if (
      assetObjId &&
      this.dictationExerciseModel &&
      typeof this.dictationExerciseModel.findOne === 'function'
    ) {
      const dictationMatch = await this.execModelQuery<any>(
        this.dictationExerciseModel.findOne({
          $or: [
            {
              status: ExamTestStatus.PUBLISHED,
              $or: [
                { audioAssetId: assetObjId },
                { 'sentences.audioAssetId': assetObjId },
              ],
            },
            {
              createdBy: actorObjId,
              $or: [
                { audioAssetId: assetObjId },
                { 'sentences.audioAssetId': assetObjId },
                { 'draft.audioAssetId': assetObjId },
                { 'draft.sentences.audioAssetId': assetObjId },
              ],
            },
          ],
        }),
      );
      if (dictationMatch) {
        return;
      }
    }

    // 2. Check ExamTest (Listening sections: creator, PUBLISHED library test, active ExamAttempt, or opened Assignment)
    if (
      assetObjId &&
      this.examTestModel &&
      typeof this.examTestModel.find === 'function'
    ) {
      const q = this.examTestModel.find({ 'parts.audioAssetId': assetObjId });
      const selQ =
        typeof (q as any)?.select === 'function'
          ? (q as any).select('_id status createdBy')
          : q;
      const matchingTests = (await this.execModelQuery<any[]>(selQ)) || [];

      if (matchingTests.length > 0) {
        const isCreator = matchingTests.some(
          (t) => t?.createdBy && extractObjectId(t.createdBy) === actorIdStr,
        );
        if (isCreator) {
          return;
        }

        const testObjIds = matchingTests
          .map((t) => (t?._id ? extractObjectId(t._id) : ''))
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));

        if (
          testObjIds.length > 0 &&
          this.examAttemptModel &&
          typeof this.examAttemptModel.findOne === 'function'
        ) {
          const attempt = await this.execModelQuery<any>(
            this.examAttemptModel.findOne({
              studentId: actorObjId,
              testId: { $in: testObjIds },
            }),
          );
          if (attempt) {
            return;
          }
        }

        let lockedByUnopenedAssignment = false;
        if (
          testObjIds.length > 0 &&
          this.assignmentModel &&
          typeof this.assignmentModel.find === 'function'
        ) {
          const assignments =
            (await this.execModelQuery<any[]>(
              this.assignmentModel.find({
                status: { $ne: AssignmentStatus.DRAFT },
                $or: [
                  { examTestId: { $in: testObjIds } },
                  { exerciseId: { $in: testObjIds } },
                ],
              }),
            )) || [];

          if (
            assignments.some(
              (a) =>
                (a?.assignedBy && extractObjectId(a.assignedBy) === actorIdStr) ||
                (a?.createdBy && extractObjectId(a.createdBy) === actorIdStr),
            )
          ) {
            return;
          }

          const nowMs = Date.now();
          const openedAssignmentIds = assignments
            .filter((a) => a && !isBeforeOpening(a, nowMs))
            .map((a) => extractObjectId(a._id))
            .filter((id) => Types.ObjectId.isValid(id))
            .map((id) => new Types.ObjectId(id));

          if (
            openedAssignmentIds.length > 0 &&
            this.studentAssignmentModel &&
            typeof this.studentAssignmentModel.findOne === 'function'
          ) {
            const sa = await this.execModelQuery<any>(
              this.studentAssignmentModel.findOne({
                studentId: actorObjId,
                assignmentId: { $in: openedAssignmentIds },
              }),
            );
            if (sa) {
              return;
            }
          }

          const unopenedAssignmentIds = assignments
            .filter((a) => a && isBeforeOpening(a, nowMs))
            .map((a) => extractObjectId(a._id))
            .filter((id) => Types.ObjectId.isValid(id))
            .map((id) => new Types.ObjectId(id));

          if (
            unopenedAssignmentIds.length > 0 &&
            this.studentAssignmentModel &&
            typeof this.studentAssignmentModel.findOne === 'function'
          ) {
            const lockedSa = await this.execModelQuery<any>(
              this.studentAssignmentModel.findOne({
                studentId: actorObjId,
                assignmentId: { $in: unopenedAssignmentIds },
                status: { $ne: StudentAssignmentStatus.EXCUSED },
              }),
            );
            if (lockedSa) {
              lockedByUnopenedAssignment = true;
            }
          }
        }

        if (
          !lockedByUnopenedAssignment &&
          matchingTests.some((t) => t?.status === ExamTestStatus.PUBLISHED)
        ) {
          return;
        }
      }
    }

    // 3. Check Exercise Bank (teacher-only bank!) & Assignment snapshots referencing objectKey (FR-H2)
    const candidateKeys = Array.from(
      new Set([objectKey, assetIdStr].filter((k): k is string => Boolean(k && k.trim()))),
    );
    if (candidateKeys.length > 0) {
      const actorIsTeacher = hasRole(actor, UserRole.TEACHER);
      if (
        actorIsTeacher &&
        this.exerciseModel &&
        typeof this.exerciseModel.findOne === 'function'
      ) {
        const exMatch = await this.execModelQuery<any>(
          this.exerciseModel.findOne({
            'audioAssets.objectKey': { $in: candidateKeys },
            $or: [
              { status: ExerciseStatus.PUBLISHED },
              { createdBy: actorObjId },
            ],
          }),
        );
        if (exMatch) {
          return;
        }
      }

      if (this.assignmentModel && typeof this.assignmentModel.find === 'function') {
        const snapshotAssignments =
          (await this.execModelQuery<any[]>(
            this.assignmentModel.find({
              status: { $ne: AssignmentStatus.DRAFT },
              'exerciseSnapshot.audioAssets.objectKey': { $in: candidateKeys },
            }),
          )) || [];

        if (
          snapshotAssignments.some(
            (a) =>
              (a?.assignedBy && extractObjectId(a.assignedBy) === actorIdStr) ||
              (a?.createdBy && extractObjectId(a.createdBy) === actorIdStr),
          )
        ) {
          return;
        }

        const nowMs = Date.now();
        const openSnapshotAsgIds = snapshotAssignments
          .filter((a) => a && !isBeforeOpening(a, nowMs))
          .map((a) => extractObjectId(a._id))
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));

        if (
          openSnapshotAsgIds.length > 0 &&
          this.studentAssignmentModel &&
          typeof this.studentAssignmentModel.findOne === 'function'
        ) {
          const sa = await this.execModelQuery<any>(
            this.studentAssignmentModel.findOne({
              studentId: actorObjId,
              assignmentId: { $in: openSnapshotAsgIds },
            }),
          );
          if (sa) {
            return;
          }
        }
      }
    }

    throw new ForbiddenException('You do not have permission to access this audio asset.');
  }

  private getApiPrefix(): string {
    return (this.configService?.get<string>('apiPrefix') || 'api/v1').replace(/^\/+|\/+$/g, '');
  }

  private getUploadDir(subdir: 'audio' | 'images'): string {
    const base = this.configService?.get<string>('storage.localPath') || './uploads';
    return path.resolve(process.cwd(), base, subdir);
  }

  private getGridFsBucket(bucketName: 'audio_files' | 'image_files') {
    if (!this.connection?.db) {
      return null;
    }
    return new mongoose.mongo.GridFSBucket(this.connection.db as any, {
      bucketName,
    });
  }

  private getSigningSecret(): string {
    const configured = this.configService?.get<string>('jwt.accessSecret')?.trim();
    return configured || DEFAULT_DEV_SIGNING_SECRET;
  }

  private signUploadIntent(
    resource: 'audio' | 'images',
    assetId: string,
    objectKey: string,
    expires: number | string,
  ): string {
    return crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(`${resource}:${assetId}:${objectKey}:${expires}`)
      .digest('hex');
  }

  private verifyUploadSignature(
    resource: 'audio' | 'images',
    assetId: string,
    objectKey: string,
    req: any,
  ): void {
    const rawExpires = req?.query?.expires;
    const rawSig = req?.query?.sig;
    if (
      (typeof rawExpires !== 'string' && typeof rawExpires !== 'number') ||
      typeof rawSig !== 'string' ||
      !String(rawExpires).trim() ||
      !rawSig.trim()
    ) {
      throw new ForbiddenException('Missing upload signature');
    }

    const expiresNum = Number(rawExpires);
    if (!Number.isFinite(expiresNum) || expiresNum < Date.now()) {
      throw new ForbiddenException('Upload signature has expired');
    }

    const expectedSig = this.signUploadIntent(
      resource,
      assetId,
      objectKey,
      String(rawExpires),
    );
    const providedBuf = Buffer.from(rawSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid upload signature');
    }
  }

  private signPlaybackStream(
    resource: 'audio' | 'images',
    objectKey: string,
    expires: number | string,
  ): string {
    return crypto
      .createHmac('sha256', this.getSigningSecret())
      .update(`stream:${resource}:${objectKey}:${expires}`)
      .digest('hex');
  }

  private verifyPlaybackSignature(
    resource: 'audio' | 'images',
    objectKey: string,
    req: any,
  ): void {
    const rawExpires = req?.query?.expires;
    const rawSig = req?.query?.sig;
    if (
      (typeof rawExpires !== 'string' && typeof rawExpires !== 'number') ||
      typeof rawSig !== 'string' ||
      !String(rawExpires).trim() ||
      !rawSig.trim()
    ) {
      throw new ForbiddenException('Missing playback signature');
    }

    const expiresNum = Number(rawExpires);
    if (!Number.isFinite(expiresNum) || expiresNum < Date.now()) {
      throw new ForbiddenException('Playback signature has expired');
    }

    const expectedSig = this.signPlaybackStream(resource, objectKey, String(rawExpires));
    const providedBuf = Buffer.from(rawSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('Invalid playback signature');
    }
  }

  private attachStreamCleanup(res: any, stream: { destroy: () => void }): void {
    if (typeof res?.on === 'function') {
      res.on('close', () => {
        stream.destroy();
      });
    }
  }

  private buildApiMediaUrl(
    resource: 'audio' | 'images',
    subPath: string,
    requestOrigin?: string,
  ): string {
    const apiPrefix = this.getApiPrefix();
    const rel = `/${apiPrefix}/media/${resource}${subPath.startsWith('/') ? subPath : `/${subPath}`}`;
    if (requestOrigin) {
      return `${requestOrigin.replace(/\/+$/, '')}${rel}`;
    }
    return rel;
  }

  private buildSignedAudioStreamUrl(
    objectKey: string,
    requestOrigin?: string,
    expiresMs = Date.now() + 3600 * 1000,
  ): string {
    const sig = this.signPlaybackStream('audio', objectKey, expiresMs);
    const baseStreamUrl = this.buildApiMediaUrl(
      'audio',
      `/stream/${encodeURIComponent(objectKey)}`,
      requestOrigin,
    );
    return `${baseStreamUrl}?expires=${expiresMs}&sig=${sig}`;
  }

  /**
   * Shared streaming upload helper writing binary request stream directly to MongoDB GridFS
   * (or local disk fallback) without buffering large files into Node.js RAM.
   */
  private async streamRequestToStorage(params: {
    req: any;
    bucketName: 'audio_files' | 'image_files';
    diskSubdir: 'audio' | 'images';
    objectKey: string;
    maxBytes: number;
    existingGridFsId?: Types.ObjectId;
    metadata: Record<string, string>;
  }): Promise<{
    useGridFs: boolean;
    gridFsFileId?: Types.ObjectId;
    localFilename?: string;
    receivedBytes: number;
  }> {
    const { req, bucketName, diskSubdir, objectKey, maxBytes, existingGridFsId, metadata } = params;
    const bucket = this.getGridFsBucket(bucketName);
    const MIN_MAGIC_HEADER_BYTES = 12;

    const validateHeaderBuffer = (buf: Buffer): boolean =>
      bucketName === 'audio_files' ? hasValidAudioMagicBytes(buf) : hasValidImageMagicBytes(buf);
    const invalidSigMessage =
      bucketName === 'audio_files'
        ? 'Invalid audio file signature'
        : 'Invalid image file signature';

    const pumpValidatedStream = (
      targetStream: NodeJS.WritableStream & {
        on: (event: string, listener: (...args: any[]) => void) => any;
        once: (event: string, listener: (...args: any[]) => void) => any;
      },
      abortCleanup: () => void,
    ): Promise<number> =>
      new Promise<number>((resolve, reject) => {
        let receivedBytes = 0;
        let aborted = false;
        let headerChecked = false;
        let headerBuf = Buffer.alloc(0);

        const failWith = (err: Error) => {
          if (aborted) return;
          aborted = true;
          abortCleanup();
          reject(err);
        };

        const writeWithBackpressure = (buf: Buffer) => {
          const ok = targetStream.write(buf);
          if (!ok && typeof req.pause === 'function' && typeof req.resume === 'function') {
            req.pause();
            targetStream.once('drain', () => {
              if (!aborted) {
                req.resume();
              }
            });
          }
        };

        req.on('data', (chunk: Buffer) => {
          if (aborted || !chunk || chunk.length === 0) return;

          receivedBytes += chunk.length;
          if (receivedBytes > maxBytes) {
            failWith(
              new PayloadTooLargeException(
                `Uploaded file exceeds maximum size limit of ${Math.round(maxBytes / (1024 * 1024))}MB`,
              ),
            );
            return;
          }

          if (!headerChecked) {
            headerBuf = headerBuf.length === 0 ? Buffer.from(chunk) : Buffer.concat([headerBuf, chunk]);
            if (headerBuf.length >= MIN_MAGIC_HEADER_BYTES) {
              headerChecked = true;
              if (!validateHeaderBuffer(headerBuf)) {
                failWith(new BadRequestException(invalidSigMessage));
                return;
              }
              const toFlush = headerBuf;
              headerBuf = Buffer.alloc(0);
              writeWithBackpressure(toFlush);
            }
            return;
          }

          writeWithBackpressure(chunk);
        });

        req.on('end', () => {
          if (aborted) return;

          if (receivedBytes <= 0) {
            failWith(new BadRequestException('Uploaded payload is empty'));
            return;
          }

          if (!headerChecked) {
            headerChecked = true;
            if (!validateHeaderBuffer(headerBuf)) {
              failWith(new BadRequestException(invalidSigMessage));
              return;
            }
            const toFlush = headerBuf;
            headerBuf = Buffer.alloc(0);
            targetStream.write(toFlush);
          }

          targetStream.end();
        });

        req.on('error', (err: Error) => {
          failWith(err);
        });

        targetStream.on('error', (err: Error) => {
          if (!aborted) {
            aborted = true;
            reject(err);
          }
        });
        targetStream.on('finish', () => {
          if (!aborted) {
            resolve(receivedBytes);
          }
        });
      });

    if (bucket) {
      if (existingGridFsId) {
        await bucket.delete(existingGridFsId).catch(() => undefined);
      }

      const uploadStream = bucket.openUploadStream(objectKey, { metadata });
      const receivedBytes = await pumpValidatedStream(uploadStream as any, () => {
        uploadStream.abort().catch(() => undefined);
      });

      return {
        useGridFs: true,
        gridFsFileId: uploadStream.id as Types.ObjectId,
        receivedBytes,
      };
    }

    const uploadsDir = this.getUploadDir(diskSubdir);
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    const targetPath = path.join(uploadsDir, objectKey);
    const writeStream = fs.createWriteStream(targetPath);

    const cleanupTargetFile = () => {
      writeStream.once('close', () => {
        fs.unlink(targetPath, () => undefined);
      });
      writeStream.destroy();
      fs.unlink(targetPath, () => undefined);
    };

    const receivedBytes = await pumpValidatedStream(writeStream, cleanupTargetFile);

    return {
      useGridFs: false,
      localFilename: objectKey,
      receivedBytes,
    };
  }

  async getPlaybackUrl(assetId: string, actor: UserDocument, requestOrigin?: string) {
    if (!actor || !actor._id) {
      throw new ForbiddenException('Authentication is required to access audio playback.');
    }
    if (!assetId || !assetId.trim()) {
      throw new BadRequestException('Asset ID is required');
    }

    const trimmed = assetId.trim();
    const id = trimmed.toLowerCase();
    const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

    if (trimmed.startsWith('/audio/')) {
      return { assetId: trimmed, streamUrl: trimmed, mimeType: getMimeFromFilename(trimmed), durationSeconds: 1800, expiresAt };
    }

    // FR-L3: Query database AudioAsset FIRST before matching static demo section aliases
    const asset = await this.audioAssetModel
      .findOne(
        Types.ObjectId.isValid(trimmed)
          ? { _id: new Types.ObjectId(trimmed) }
          : { objectKey: trimmed },
      )
      .exec();

    if (asset) {
      if (asset.status !== AudioAssetStatus.READY) {
        throw new BadRequestException('Audio upload has not completed yet.');
      }
      await this.assertCanAccessAudioPlayback({
        actor,
        assetId: asset._id,
        objectKey: asset.objectKey,
        uploadedBy: asset.uploadedBy,
      });
      const resolvedMime = asset.mimeType || getMimeFromFilename(asset.filename);
      if (asset.storageDriver === AudioStorageDriver.S3 && this.s3StorageService?.isEnabled()) {
        const signedGetUrl = await this.s3StorageService.createPresignedGetUrl({
          key: `audio/${asset.objectKey}`,
          expiresInSeconds: 3600,
          responseContentType: resolvedMime,
        });
        return {
          assetId: asset._id.toHexString(),
          streamUrl: signedGetUrl,
          mimeType: resolvedMime,
          durationSeconds: asset.durationSeconds ?? 0,
          expiresAt,
        };
      }
      const expiresMs = new Date(expiresAt).getTime();
      return {
        assetId: asset._id.toHexString(),
        streamUrl: this.buildSignedAudioStreamUrl(asset.objectKey, requestOrigin, expiresMs),
        mimeType: resolvedMime,
        durationSeconds: asset.durationSeconds ?? 0,
        expiresAt,
      };
    }

    if (!Types.ObjectId.isValid(trimmed)) {
      if (id.includes('section1') || id === 'audio-list-s1' || id === 'audio-part-1' || id === 'audio-1') {
        return { assetId: trimmed, streamUrl: '/audio/ielts-listening-section1.wav', mimeType: 'audio/wav', durationSeconds: 1800, expiresAt };
      }
      if (id.includes('section2') || id === 'audio-list-s2' || id === 'audio-part-2' || id === 'audio-2') {
        return { assetId: trimmed, streamUrl: '/audio/ielts-listening-section2.wav', mimeType: 'audio/wav', durationSeconds: 1800, expiresAt };
      }
      if (id.includes('section3') || id === 'audio-list-s3' || id === 'audio-part-3' || id === 'audio-3') {
        return { assetId: trimmed, streamUrl: '/audio/ielts-listening-section3.wav', mimeType: 'audio/wav', durationSeconds: 1800, expiresAt };
      }
      if (id.includes('section4') || id === 'audio-list-s4' || id === 'audio-part-4' || id === 'audio-4') {
        return { assetId: trimmed, streamUrl: '/audio/ielts-listening-section4.wav', mimeType: 'audio/wav', durationSeconds: 1800, expiresAt };
      }
      if (id.includes('sound-check') || id === 'sound_check') {
        return { assetId: trimmed, streamUrl: '/audio/sound-check.wav', mimeType: 'audio/wav', durationSeconds: 15, expiresAt };
      }
    }

    const uploadsDir = this.getUploadDir('audio');
    if (fs.existsSync(uploadsDir)) {
      const expiresMs = new Date(expiresAt).getTime();
      const exactPath = path.join(uploadsDir, trimmed.replace(/[^a-zA-Z0-9._-]/g, '_'));
      if (fs.existsSync(exactPath)) {
        const fname = path.basename(exactPath);
        await this.assertCanAccessAudioPlayback({
          actor,
          assetId: trimmed,
          objectKey: fname,
        });
        return {
          assetId: trimmed,
          streamUrl: this.buildSignedAudioStreamUrl(fname, requestOrigin, expiresMs),
          mimeType: getMimeFromFilename(fname),
          durationSeconds: 0,
          expiresAt,
        };
      }
      const prefixMatch = fs.readdirSync(uploadsDir).find((f) => f.startsWith(`${trimmed}-`));
      if (prefixMatch) {
        await this.assertCanAccessAudioPlayback({
          actor,
          assetId: trimmed,
          objectKey: prefixMatch,
        });
        return {
          assetId: trimmed,
          streamUrl: this.buildSignedAudioStreamUrl(prefixMatch, requestOrigin, expiresMs),
          mimeType: getMimeFromFilename(prefixMatch),
          durationSeconds: 0,
          expiresAt,
        };
      }
    }

    throw new NotFoundException('Audio asset not found');
  }

  async createUploadIntent(dto: AudioUploadIntentDto, actor: UserDocument, requestOrigin?: string) {
    if (dto.fileSize > MAX_AUDIO_BYTES) {
      throw new BadRequestException('Audio file exceeds the maximum size limit of 50MB');
    }

    const assetObjectId = new Types.ObjectId();
    const assetId = assetObjectId.toHexString();
    const cleanName = dto.filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'audio.mp3';
    const objectKey = `${assetId}-${cleanName}`;
    const expiresAtDate = new Date(Date.now() + 1800 * 1000);
    const useS3 = Boolean(this.s3StorageService?.isEnabled());

    await this.audioAssetModel.create({
      _id: assetObjectId,
      objectKey,
      filename: dto.filename,
      mimeType: dto.mimeType,
      fileSize: dto.fileSize,
      status: AudioAssetStatus.PENDING,
      storageDriver: useS3
        ? AudioStorageDriver.S3
        : this.getGridFsBucket('audio_files')
          ? AudioStorageDriver.GRIDFS
          : AudioStorageDriver.DISK,
      expiresAt: expiresAtDate,
      uploadedBy: actor._id,
    });

    if (useS3) {
      const uploadUrl = await this.s3StorageService!.createPresignedPutUrl({
        key: `staging/audio/${objectKey}`,
        contentType: dto.mimeType,
        expiresInSeconds: 300,
      });
      return {
        assetId,
        objectKey,
        uploadUrl,
        expiresAt: new Date(Date.now() + 300 * 1000).toISOString(),
      };
    }

    const expires = expiresAtDate.getTime();
    const sig = this.signUploadIntent('audio', assetId, objectKey, expires);
    const baseUploadUrl = this.buildApiMediaUrl(
      'audio',
      `/upload/${encodeURIComponent(objectKey)}`,
      requestOrigin,
    );

    return {
      assetId,
      objectKey,
      uploadUrl: `${baseUploadUrl}?expires=${expires}&sig=${sig}`,
      expiresAt: expiresAtDate.toISOString(),
    };
  }

  async handleBinaryUpload(key: string, req: any, requestOrigin?: string) {
    const cleanKey = decodeURIComponent(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    const asset = await this.audioAssetModel
      .findOne(
        Types.ObjectId.isValid(cleanKey)
          ? { _id: new Types.ObjectId(cleanKey) }
          : { objectKey: cleanKey },
      )
      .exec();

    if (!asset) {
      throw new NotFoundException('Audio upload intent not found or invalid key');
    }

    this.verifyUploadSignature('audio', asset._id.toHexString(), asset.objectKey, req);

    if (asset.status !== AudioAssetStatus.PENDING) {
      throw new ConflictException(
        'Media asset has already been uploaded and cannot be overwritten',
      );
    }

    if (asset.expiresAt && asset.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Upload URL has expired. Please start a new upload.');
    }

    const stored = await this.streamRequestToStorage({
      req,
      bucketName: 'audio_files',
      diskSubdir: 'audio',
      objectKey: asset.objectKey,
      maxBytes: MAX_AUDIO_BYTES,
      existingGridFsId: asset.gridFsFileId,
      metadata: {
        assetId: asset._id.toHexString(),
        originalFilename: asset.filename,
        mimeType: asset.mimeType,
        uploadedBy: String(asset.uploadedBy),
      },
    });

    asset.status = AudioAssetStatus.READY;
    asset.actualSize = stored.receivedBytes;
    asset.storageDriver = stored.useGridFs ? AudioStorageDriver.GRIDFS : AudioStorageDriver.DISK;
    if (stored.gridFsFileId) asset.gridFsFileId = stored.gridFsFileId;
    if (stored.localFilename) asset.localFilename = stored.localFilename;
    await asset.save();

    return {
      ok: true,
      assetId: asset._id.toHexString(),
      objectKey: asset.objectKey,
      sizeBytes: stored.receivedBytes,
      streamUrl: this.buildSignedAudioStreamUrl(asset.objectKey, requestOrigin),
    };
  }

  async completeUpload(dto: AudioUploadCompleteDto, actor: UserDocument) {
    if (!Types.ObjectId.isValid(dto.assetId)) {
      return { ok: true };
    }

    const asset = await this.audioAssetModel.findById(dto.assetId).exec();
    if (!asset) {
      throw new NotFoundException('Audio asset not found');
    }

    if (
      !isAdminActor(actor) &&
      String(asset.uploadedBy) !== String(actor._id)
    ) {
      throw new ForbiddenException('You do not have permission to complete this upload');
    }

    if (
      asset.storageDriver === AudioStorageDriver.S3 &&
      asset.status !== AudioAssetStatus.READY &&
      this.s3StorageService?.isEnabled()
    ) {
      const stagingKey = `staging/audio/${asset.objectKey}`;
      const finalKey = `audio/${asset.objectKey}`;
      let inspection;
      try {
        inspection = await this.s3StorageService.inspectObjectHeader(stagingKey, 16);
      } catch {
        throw new BadRequestException('Audio upload has not completed in object storage');
      }

      if (inspection.contentLength <= 0) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new BadRequestException('Uploaded payload is empty');
      }
      if (inspection.contentLength > MAX_AUDIO_BYTES) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new PayloadTooLargeException('Uploaded file exceeds maximum size limit of 50MB');
      }
      if (!hasValidAudioMagicBytes(inspection.headerBuffer)) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new BadRequestException('Invalid audio file signature');
      }

      await this.s3StorageService.promoteObject(stagingKey, finalKey);
      asset.status = AudioAssetStatus.READY;
      asset.actualSize = inspection.contentLength;
      if (dto.durationSeconds !== undefined) {
        asset.durationSeconds = dto.durationSeconds;
      }
      await asset.save();

      return {
        ok: true,
        assetId: asset._id.toHexString(),
        status: asset.status,
      };
    }

    if (dto.durationSeconds !== undefined) {
      asset.durationSeconds = dto.durationSeconds;
      await asset.save();
    }

    return {
      ok: asset.status === AudioAssetStatus.READY,
      assetId: asset._id.toHexString(),
      status: asset.status,
    };
  }

  async streamAudio(filenameOrKey: string, req: any, res: any) {
    const cleanKey = decodeURIComponent(filenameOrKey).replace(/[^a-zA-Z0-9._-]/g, '_');
    const asset = await this.audioAssetModel
      .findOne(
        Types.ObjectId.isValid(cleanKey)
          ? { _id: new Types.ObjectId(cleanKey) }
          : { objectKey: cleanKey },
      )
      .exec();

    const signedObjectKey = asset?.objectKey || cleanKey;
    this.verifyPlaybackSignature('audio', signedObjectKey, req);

    if (asset) {
      if (asset.storageDriver === AudioStorageDriver.S3 && this.s3StorageService?.isEnabled()) {
        const signedGetUrl = await this.s3StorageService.createPresignedGetUrl({
          key: `audio/${asset.objectKey}`,
          expiresInSeconds: 3600,
          responseContentType: asset.mimeType || getMimeFromFilename(asset.filename),
        });
        res.redirect(302, signedGetUrl);
        return;
      }
    }

    const bucket = this.getGridFsBucket('audio_files');

    if (asset?.gridFsFileId && bucket) {
      const fileDoc = await bucket.find({ _id: asset.gridFsFileId }).next();
      if (fileDoc) {
        const total = fileDoc.length;
        const contentType = asset.mimeType || getMimeFromFilename(asset.filename);
        const range = req.headers?.range;

        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
          if (!match) {
            res.status(416).set({ 'Content-Range': `bytes */${total}` }).end();
            return;
          }
          const start = match[1]
            ? parseInt(match[1], 10)
            : Math.max(0, total - parseInt(match[2], 10));
          const end =
            match[2] && match[1]
              ? Math.min(total - 1, parseInt(match[2], 10))
              : total - 1;

          if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || start > end) {
            res.status(416).set({ 'Content-Range': `bytes */${total}` }).end();
            return;
          }

          const chunkSize = end - start + 1;
          res.status(206).set({
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': contentType,
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'Cache-Control': 'private, max-age=3600',
          });

          const downloadStream = bucket.openDownloadStream(asset.gridFsFileId, {
            start,
            end: end + 1,
          });
          this.attachStreamCleanup(res, downloadStream);
          downloadStream.on('error', (err) => {
            this.logger.warn(`GridFS range stream interrupted: ${err.message}`);
            if (!res.headersSent) res.status(500).end();
            else res.end();
          });
          downloadStream.pipe(res);
          return;
        }

        res.status(200).set({
          'Accept-Ranges': 'bytes',
          'Content-Length': String(total),
          'Content-Type': contentType,
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'Cache-Control': 'private, max-age=3600',
        });

        const downloadStream = bucket.openDownloadStream(asset.gridFsFileId);
        this.attachStreamCleanup(res, downloadStream);
        downloadStream.on('error', (err) => {
          this.logger.warn(`GridFS stream interrupted: ${err.message}`);
          if (!res.headersSent) res.status(500).end();
          else res.end();
        });
        downloadStream.pipe(res);
        return;
      }
    }

    const uploadsDir = this.getUploadDir('audio');
    const targetName = asset?.localFilename || asset?.objectKey || cleanKey;
    let filePath = path.join(uploadsDir, targetName);
    if (!fs.existsSync(filePath)) {
      filePath = path.join(process.cwd(), 'frontend', 'public', 'audio', cleanKey);
    }
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Audio file not found');
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const contentType = asset?.mimeType || getMimeFromFilename(targetName);
    const range = req.headers?.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (!match) {
        res.status(416).set({ 'Content-Range': `bytes */${total}` }).end();
        return;
      }
      const start = match[1]
        ? parseInt(match[1], 10)
        : Math.max(0, total - parseInt(match[2], 10));
      const end =
        match[2] && match[1]
          ? Math.min(total - 1, parseInt(match[2], 10))
          : total - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || start > end) {
        res.status(416).set({ 'Content-Range': `bytes */${total}` }).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206).set({
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Content-Type': contentType,
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cache-Control': 'private, max-age=3600',
      });
      const rangeReadStream = fs.createReadStream(filePath, { start, end });
      this.attachStreamCleanup(res, rangeReadStream);
      rangeReadStream.pipe(res);
      return;
    }

    res.status(200).set({
      'Accept-Ranges': 'bytes',
      'Content-Length': String(total),
      'Content-Type': contentType,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'private, max-age=3600',
    });
    const fullReadStream = fs.createReadStream(filePath);
    this.attachStreamCleanup(res, fullReadStream);
    fullReadStream.pipe(res);
  }

  // ─── Image Upload & Streaming (for IELTS Diagrams, Maps, Charts) ──────────

  async createImageUploadIntent(
    dto: ImageUploadIntentDto,
    actor: UserDocument,
    requestOrigin?: string,
  ) {
    if (!this.imageAssetModel) {
      throw new BadRequestException('Image asset storage is not configured');
    }
    if (dto.fileSize > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Image file exceeds the maximum size limit of 10MB');
    }

    const assetObjectId = new Types.ObjectId();
    const assetId = assetObjectId.toHexString();
    const cleanName = dto.filename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'image.png';
    const objectKey = `${assetId}-${cleanName}`;
    const expiresAtDate = new Date(Date.now() + 1800 * 1000);
    const useS3 = Boolean(this.s3StorageService?.isEnabled());

    await this.imageAssetModel.create({
      _id: assetObjectId,
      objectKey,
      filename: dto.filename,
      mimeType: dto.mimeType,
      fileSize: dto.fileSize,
      status: ImageAssetStatus.PENDING,
      storageDriver: useS3
        ? ImageStorageDriver.S3
        : this.getGridFsBucket('image_files')
          ? ImageStorageDriver.GRIDFS
          : ImageStorageDriver.DISK,
      expiresAt: expiresAtDate,
      uploadedBy: actor._id,
    });

    if (useS3) {
      const stagingKey = `staging/images/${objectKey}`;
      const finalKey = `images/${objectKey}`;
      const publicUrl = this.s3StorageService!.buildPublicObjectUrl(finalKey);
      const streamUrl =
        publicUrl ||
        this.buildApiMediaUrl(
          'images',
          `/stream/${encodeURIComponent(objectKey)}`,
          requestOrigin,
        );
      const uploadUrl = await this.s3StorageService!.createPresignedPutUrl({
        key: stagingKey,
        contentType: dto.mimeType,
        expiresInSeconds: 300,
      });
      return {
        assetId,
        objectKey,
        uploadUrl,
        streamUrl,
        expiresAt: new Date(Date.now() + 300 * 1000).toISOString(),
      };
    }

    const streamUrl = this.buildApiMediaUrl(
      'images',
      `/stream/${encodeURIComponent(objectKey)}`,
      requestOrigin,
    );

    const expires = expiresAtDate.getTime();
    const sig = this.signUploadIntent('images', assetId, objectKey, expires);
    const baseUploadUrl = this.buildApiMediaUrl(
      'images',
      `/upload/${encodeURIComponent(objectKey)}`,
      requestOrigin,
    );

    return {
      assetId,
      objectKey,
      uploadUrl: `${baseUploadUrl}?expires=${expires}&sig=${sig}`,
      streamUrl,
      expiresAt: expiresAtDate.toISOString(),
    };
  }

  async handleImageBinaryUpload(key: string, req: any, requestOrigin?: string) {
    if (!this.imageAssetModel) {
      throw new BadRequestException('Image asset storage is not configured');
    }

    const cleanKey = decodeURIComponent(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    const asset = await this.imageAssetModel
      .findOne(
        Types.ObjectId.isValid(cleanKey)
          ? { _id: new Types.ObjectId(cleanKey) }
          : { objectKey: cleanKey },
      )
      .exec();

    if (!asset) {
      throw new NotFoundException('Image upload intent not found or invalid key');
    }

    this.verifyUploadSignature('images', asset._id.toHexString(), asset.objectKey, req);

    if (asset.status !== ImageAssetStatus.PENDING) {
      throw new ConflictException(
        'Media asset has already been uploaded and cannot be overwritten',
      );
    }

    if (asset.expiresAt && asset.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Image upload URL has expired. Please try again.');
    }

    const stored = await this.streamRequestToStorage({
      req,
      bucketName: 'image_files',
      diskSubdir: 'images',
      objectKey: asset.objectKey,
      maxBytes: MAX_IMAGE_BYTES,
      existingGridFsId: asset.gridFsFileId,
      metadata: {
        assetId: asset._id.toHexString(),
        originalFilename: asset.filename,
        mimeType: asset.mimeType,
        uploadedBy: String(asset.uploadedBy),
      },
    });

    asset.status = ImageAssetStatus.READY;
    asset.actualSize = stored.receivedBytes;
    asset.storageDriver = stored.useGridFs ? ImageStorageDriver.GRIDFS : ImageStorageDriver.DISK;
    if (stored.gridFsFileId) asset.gridFsFileId = stored.gridFsFileId;
    if (stored.localFilename) asset.localFilename = stored.localFilename;
    await asset.save();

    const streamUrl = this.buildApiMediaUrl(
      'images',
      `/stream/${encodeURIComponent(asset.objectKey)}`,
      requestOrigin,
    );

    return {
      ok: true,
      assetId: asset._id.toHexString(),
      objectKey: asset.objectKey,
      sizeBytes: stored.receivedBytes,
      url: streamUrl,
      streamUrl,
    };
  }

  async completeImageUpload(dto: ImageUploadCompleteDto, actor: UserDocument) {
    if (!this.imageAssetModel) {
      throw new BadRequestException('Image asset storage is not configured');
    }
    if (!Types.ObjectId.isValid(dto.assetId)) {
      return { ok: true };
    }

    const asset = await this.imageAssetModel.findById(dto.assetId).exec();
    if (!asset) {
      throw new NotFoundException('Image asset not found');
    }

    if (
      !isAdminActor(actor) &&
      String(asset.uploadedBy) !== String(actor._id)
    ) {
      throw new ForbiddenException('You do not have permission to complete this upload');
    }

    if (
      asset.storageDriver === ImageStorageDriver.S3 &&
      asset.status !== ImageAssetStatus.READY &&
      this.s3StorageService?.isEnabled()
    ) {
      const stagingKey = `staging/images/${asset.objectKey}`;
      const finalKey = `images/${asset.objectKey}`;
      let inspection;
      try {
        inspection = await this.s3StorageService.inspectObjectHeader(stagingKey, 16);
      } catch {
        throw new BadRequestException('Image upload has not completed in object storage');
      }

      if (inspection.contentLength <= 0) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new BadRequestException('Uploaded payload is empty');
      }
      if (inspection.contentLength > MAX_IMAGE_BYTES) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new PayloadTooLargeException('Uploaded file exceeds maximum size limit of 10MB');
      }
      if (!hasValidImageMagicBytes(inspection.headerBuffer)) {
        await this.s3StorageService.deleteObject(stagingKey).catch(() => undefined);
        throw new BadRequestException('Invalid image file signature');
      }

      await this.s3StorageService.promoteObject(stagingKey, finalKey);
      asset.status = ImageAssetStatus.READY;
      asset.actualSize = inspection.contentLength;
      await asset.save();
    }

    return {
      ok: asset.status === ImageAssetStatus.READY,
      assetId: asset._id.toHexString(),
      status: asset.status,
    };
  }

  async streamImage(filenameOrKey: string, res: any) {
    const cleanKey = decodeURIComponent(filenameOrKey).replace(/[^a-zA-Z0-9._-]/g, '_');
    const asset = this.imageAssetModel
      ? await this.imageAssetModel
          .findOne(
            Types.ObjectId.isValid(cleanKey)
              ? { _id: new Types.ObjectId(cleanKey) }
              : { objectKey: cleanKey },
          )
          .exec()
      : null;

    if (asset?.storageDriver === ImageStorageDriver.S3 && this.s3StorageService?.isEnabled()) {
      if (asset.status !== ImageAssetStatus.READY) {
        throw new NotFoundException('Image file not found');
      }
      const s3Key = `images/${asset.objectKey}`;
      const publicUrl = this.s3StorageService.buildPublicObjectUrl(s3Key);
      const targetUrl =
        publicUrl ||
        (await this.s3StorageService.createPresignedGetUrl({
          key: s3Key,
          expiresInSeconds: 300,
          responseContentType: asset.mimeType || getMimeFromFilename(asset.filename),
        }));
      if (typeof res.set === 'function') {
        res.set({
          'Cache-Control': publicUrl
            ? 'public, max-age=31536000, immutable'
            : 'private, max-age=240',
        });
      }
      res.redirect(302, targetUrl);
      return;
    }

    const bucket = this.getGridFsBucket('image_files');
    if (asset?.gridFsFileId && bucket) {
      const fileDoc = await bucket.find({ _id: asset.gridFsFileId }).next();
      if (fileDoc) {
        const contentType = asset.mimeType || getMimeFromFilename(asset.filename);
        res.status(200).set({
          'Content-Length': String(fileDoc.length),
          'Content-Type': contentType,
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        const downloadStream = bucket.openDownloadStream(asset.gridFsFileId);
        this.attachStreamCleanup(res, downloadStream);
        downloadStream.on('error', (err) => {
          this.logger.warn(`GridFS image stream interrupted: ${err.message}`);
          if (!res.headersSent) res.status(500).end();
          else res.end();
        });
        downloadStream.pipe(res);
        return;
      }
    }

    const uploadsDir = this.getUploadDir('images');
    const targetName = asset?.localFilename || asset?.objectKey || cleanKey;
    const filePath = path.join(uploadsDir, targetName);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Image file not found');
    }

    const stat = fs.statSync(filePath);
    const contentType = asset?.mimeType || getMimeFromFilename(targetName);
    res.status(200).set({
      'Content-Length': String(stat.size),
      'Content-Type': contentType,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    const imageReadStream = fs.createReadStream(filePath);
    this.attachStreamCleanup(res, imageReadStream);
    imageReadStream.pipe(res);
  }
}
