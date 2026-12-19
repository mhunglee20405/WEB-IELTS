import mongoose, { Model, Schema } from 'mongoose';

import { UserSchema } from '../schemas/user.schema';
import { StudentProfileSchema } from '../schemas/student-profile.schema';
import { TeacherProfileSchema } from '../schemas/teacher-profile.schema';
import { CourseSchema } from '../schemas/course.schema';
import { EnrollmentSchema } from '../schemas/enrollment.schema';
import { LessonSchema } from '../schemas/lesson.schema';
import { ExerciseSchema } from '../schemas/exercise.schema';
import { AssignmentSchema } from '../schemas/assignment.schema';
import { StudentAssignmentSchema } from '../schemas/student-assignment.schema';
import { SubmissionSchema } from '../schemas/submission.schema';
import { ExamTestSchema } from '../schemas/exam-test.schema';
import { ExamAttemptSchema } from '../schemas/exam-attempt.schema';
import { TranslationSubmissionSchema } from '../schemas/translation-submission.schema';
import { ExtensionRequestSchema } from '../schemas/extension-request.schema';
import { PenaltyTransactionSchema } from '../schemas/penalty-transaction.schema';
import { NotificationSchema } from '../schemas/notification.schema';
import { AuditLogSchema } from '../schemas/audit-log.schema';
import { EmailDeliverySchema } from '../schemas/email-delivery.schema';
import { AudioAssetSchema } from '../schemas/audio-asset.schema';
import { ImageAssetSchema } from '../schemas/image-asset.schema';
import { PassageVocabSchema } from '../schemas/passage-vocab.schema';
import { UserVocabNotebookSchema } from '../schemas/user-vocab-notebook.schema';
import { SystemSettingsSchema } from '../schemas/system-settings.schema';
import { FeedbackSchema } from '../schemas/feedback.schema';
import { StudentStudyDailySchema } from '../schemas/student-study-daily.schema';
import { DictationExerciseSchema } from '../schemas/dictation-exercise.schema';
import { DictationProgressSchema } from '../schemas/dictation-progress.schema';
import { DailyGoalSchema } from '../schemas/daily-goal.schema';
import { MockExamSessionSchema } from '../schemas/mock-exam-session.schema';
import { MockExamParticipationSchema } from '../schemas/mock-exam-participation.schema';
import { redactMongoCredentials } from './r2-backup';

export interface ScriptModelEntry {
  collection: string;
  modelName: string;
  schema: Schema;
}

export const SCRIPT_MODEL_DEFINITIONS: readonly ScriptModelEntry[] = [
  { collection: 'users', modelName: 'User', schema: UserSchema },
  { collection: 'student_profiles', modelName: 'StudentProfile', schema: StudentProfileSchema },
  { collection: 'teacher_profiles', modelName: 'TeacherProfile', schema: TeacherProfileSchema },
  { collection: 'courses', modelName: 'Course', schema: CourseSchema },
  { collection: 'enrollments', modelName: 'Enrollment', schema: EnrollmentSchema },
  { collection: 'lessons', modelName: 'Lesson', schema: LessonSchema },
  { collection: 'exercises', modelName: 'Exercise', schema: ExerciseSchema },
  { collection: 'assignments', modelName: 'Assignment', schema: AssignmentSchema },
  {
    collection: 'student_assignments',
    modelName: 'StudentAssignment',
    schema: StudentAssignmentSchema,
  },
  { collection: 'submissions', modelName: 'Submission', schema: SubmissionSchema },
  { collection: 'exam_tests', modelName: 'ExamTest', schema: ExamTestSchema },
  { collection: 'exam_attempts', modelName: 'ExamAttempt', schema: ExamAttemptSchema },
  {
    collection: 'translation_submissions',
    modelName: 'TranslationSubmission',
    schema: TranslationSubmissionSchema,
  },
  {
    collection: 'extension_requests',
    modelName: 'ExtensionRequest',
    schema: ExtensionRequestSchema,
  },
  {
    collection: 'penalty_transactions',
    modelName: 'PenaltyTransaction',
    schema: PenaltyTransactionSchema,
  },
  { collection: 'notifications', modelName: 'Notification', schema: NotificationSchema },
  { collection: 'audit_logs', modelName: 'AuditLog', schema: AuditLogSchema },
  { collection: 'email_deliveries', modelName: 'EmailDelivery', schema: EmailDeliverySchema },
  { collection: 'audio_assets', modelName: 'AudioAsset', schema: AudioAssetSchema },
  { collection: 'image_assets', modelName: 'ImageAsset', schema: ImageAssetSchema },
  { collection: 'passage_vocabs', modelName: 'PassageVocab', schema: PassageVocabSchema },
  {
    collection: 'user_vocab_notebooks',
    modelName: 'UserVocabNotebook',
    schema: UserVocabNotebookSchema,
  },
  { collection: 'system_settings', modelName: 'SystemSettings', schema: SystemSettingsSchema },
  { collection: 'feedbacks', modelName: 'Feedback', schema: FeedbackSchema },
  {
    collection: 'student_study_daily',
    modelName: 'StudentStudyDaily',
    schema: StudentStudyDailySchema,
  },
  {
    collection: 'dictation_exercises',
    modelName: 'DictationExercise',
    schema: DictationExerciseSchema,
  },
  {
    collection: 'dictation_progresses',
    modelName: 'DictationProgress',
    schema: DictationProgressSchema,
  },
  {
    collection: 'daily_goals',
    modelName: 'DailyGoal',
    schema: DailyGoalSchema,
  },
  {
    collection: 'mock_exam_sessions',
    modelName: 'MockExamSession',
    schema: MockExamSessionSchema,
  },
  {
    collection: 'mock_exam_participations',
    modelName: 'MockExamParticipation',
    schema: MockExamParticipationSchema,
  },
] as const;

export const GRIDFS_BUCKET_COLLECTIONS = [
  'audio_files.files',
  'audio_files.chunks',
  'image_files.files',
  'image_files.chunks',
] as const;

export function registerAllScriptModels(
  conn: typeof mongoose = mongoose,
): Record<string, Model<any>> {
  const models: Record<string, Model<any>> = {};
  for (const def of SCRIPT_MODEL_DEFINITIONS) {
    models[def.collection] =
      (conn.models[def.modelName] as Model<any>) ||
      conn.model<any>(def.modelName, def.schema, def.collection);
  }
  return models;
}

export async function dropGridFsCollections(
  db: mongoose.mongo.Db | undefined,
): Promise<string[]> {
  if (!db) return [];
  const dropped: string[] = [];
  const existing = await db.listCollections().toArray();
  const existingNames = new Set(existing.map((c) => c.name));

  for (const colName of GRIDFS_BUCKET_COLLECTIONS) {
    if (!existingNames.has(colName)) continue;
    try {
      await db.dropCollection(colName);
      dropped.push(colName);
    } catch (err: any) {
      // Ignore NamespaceNotFound (code 26)
      if (err?.code !== 26) {
        throw err;
      }
    }
  }
  return dropped;
}

export async function deleteGridFsFilesByIds(
  db: mongoose.mongo.Db | undefined,
  bucketPrefix: 'audio_files' | 'image_files',
  fileIds: unknown[],
): Promise<void> {
  if (!db || fileIds.length === 0) return;
  const existing = await db.listCollections().toArray();
  const existingNames = new Set(existing.map((c) => c.name));
  const filesCol = `${bucketPrefix}.files`;
  const chunksCol = `${bucketPrefix}.chunks`;

  if (existingNames.has(chunksCol)) {
    await db.collection(chunksCol).deleteMany({ files_id: { $in: fileIds as any[] } });
  }
  if (existingNames.has(filesCol)) {
    await db.collection(filesCol).deleteMany({ _id: { $in: fileIds as any[] } });
  }
}

const MONGO_URI_REGEX = /^(mongodb(?:\+srv)?:\/\/[^/?#]+)(?:\/([^?#]*))?(\?[^#]*)?(#.*)?$/i;

export function extractMongoUriDbName(uri: string): string | null {
  const trimmed = (uri || '').trim();
  const match = trimmed.match(MONGO_URI_REGEX);
  if (!match || !match[2]) {
    return null;
  }
  return decodeURIComponent(match[2]);
}

export function replaceMongoUriDbName(uri: string, targetDb: string): string {
  const trimmedUri = (uri || '').trim();
  const trimmedDb = (targetDb || '').trim();
  if (!trimmedDb || /[/?#\s]/.test(trimmedDb)) {
    throw new Error(`Invalid target MongoDB database name: "${targetDb}"`);
  }

  const match = trimmedUri.match(MONGO_URI_REGEX);
  if (!match) {
    throw new Error(`Invalid MongoDB connection URI format: ${redactMongoCredentials(trimmedUri)}`);
  }

  const authority = match[1];
  const query = match[3] || '';
  const hash = match[4] || '';
  return `${authority}/${encodeURIComponent(trimmedDb)}${query}${hash}`;
}

export function parseCliKeyValues(args: string[] = process.argv.slice(2)): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      if (arg === '-f') {
        result.f = 'true';
      }
      continue;
    }
    const stripped = arg.slice(2);
    const eqIdx = stripped.indexOf('=');
    if (eqIdx !== -1) {
      const key = stripped.slice(0, eqIdx).trim();
      const val = stripped.slice(eqIdx + 1);
      if (key) {
        result[key] = val;
      }
    } else {
      const key = stripped.trim();
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        result[key] = next;
        i += 1;
      } else if (key) {
        result[key] = 'true';
      }
    }
  }
  return result;
}

export { redactMongoCredentials };
