import * as fs from 'fs';
import * as path from 'path';
import mongoose from 'mongoose';
import {
  dropGridFsCollections,
  extractMongoUriDbName,
  GRIDFS_BUCKET_COLLECTIONS,
  parseCliKeyValues,
  registerAllScriptModels,
  replaceMongoUriDbName,
  SCRIPT_MODEL_DEFINITIONS,
} from './script-models.util';
import { parseBootstrapCliArgs } from './bootstrap-admin';

describe('Database Operational Scripts & 30-Schema Coverage', () => {
  it('registers all 30 Mongoose schema collections matching src/database/schemas/*.schema.ts', () => {
    const schemasDir = path.resolve(__dirname, '../schemas');
    const schemaFiles = fs
      .readdirSync(schemasDir)
      .filter((f) => f.endsWith('.schema.ts'))
      .sort();

    expect(schemaFiles).toHaveLength(30);
    expect(SCRIPT_MODEL_DEFINITIONS).toHaveLength(30);

    const models = registerAllScriptModels(mongoose);
    expect(Object.keys(models)).toHaveLength(30);

    const requiredCollections = [
      'users',
      'student_profiles',
      'teacher_profiles',
      'courses',
      'enrollments',
      'lessons',
      'exercises',
      'assignments',
      'student_assignments',
      'submissions',
      'exam_tests',
      'exam_attempts',
      'translation_submissions',
      'extension_requests',
      'penalty_transactions',
      'notifications',
      'audit_logs',
      'email_deliveries',
      'audio_assets',
      'image_assets',
      'passage_vocabs',
      'user_vocab_notebooks',
      'system_settings',
      'feedbacks',
      'student_study_daily',
      'dictation_exercises',
      'dictation_progresses',
      'daily_goals',
      'mock_exam_sessions',
      'mock_exam_participations',
    ];
    expect(Object.keys(models).sort()).toEqual(requiredCollections.sort());
  });

  it('extracts and replaces DB name safely across multi-host Replica Set and SRV MongoDB URIs without new URL()', () => {
    const multiHostUri =
      'mongodb://ielts_app:Secret123@mongo1:27017,mongo2:27017,mongo3:27017/ielts_lms_prod?replicaSet=rs0&authSource=admin';
    expect(extractMongoUriDbName(multiHostUri)).toBe('ielts_lms_prod');
    expect(replaceMongoUriDbName(multiHostUri, 'ielts_lms_restore_test')).toBe(
      'mongodb://ielts_app:Secret123@mongo1:27017,mongo2:27017,mongo3:27017/ielts_lms_restore_test?replicaSet=rs0&authSource=admin',
    );

    const noDbMultiHost = 'mongodb://mongo1:27017,mongo2:27017?replicaSet=rs0';
    expect(extractMongoUriDbName(noDbMultiHost)).toBeNull();
    expect(replaceMongoUriDbName(noDbMultiHost, 'ielts_lms_test')).toBe(
      'mongodb://mongo1:27017,mongo2:27017/ielts_lms_test?replicaSet=rs0',
    );

    const srvUri = 'mongodb+srv://admin:Pass@cluster0.abc.mongodb.net/ielts_lms?retryWrites=true';
    expect(replaceMongoUriDbName(srvUri, 'ielts_lms_customer')).toBe(
      'mongodb+srv://admin:Pass@cluster0.abc.mongodb.net/ielts_lms_customer?retryWrites=true',
    );
  });

  it('drops existing GridFS audio_files.* and image_files.* collections cleanly', async () => {
    const dropped: string[] = [];
    const mockDb: any = {
      listCollections: () => ({
        toArray: async () => [
          { name: 'users' },
          { name: 'audio_files.files' },
          { name: 'audio_files.chunks' },
          { name: 'image_files.files' },
        ],
      }),
      dropCollection: async (colName: string) => {
        dropped.push(colName);
      },
    };

    const result = await dropGridFsCollections(mockDb);
    expect(GRIDFS_BUCKET_COLLECTIONS).toHaveLength(4);
    expect(result).toEqual(['audio_files.files', 'audio_files.chunks', 'image_files.files']);
    expect(dropped).toEqual(['audio_files.files', 'audio_files.chunks', 'image_files.files']);
  });

  it('parses both --flag=val and --flag val CLI syntax for bootstrap-admin and DB scripts', () => {
    expect(
      parseBootstrapCliArgs([
        '--email=admin@riseielts.com',
        '--password',
        'Str0ng!Pass=99',
        '--fullname',
        'RISE System Admin',
      ]),
    ).toEqual({
      email: 'admin@riseielts.com',
      password: 'Str0ng!Pass=99',
      fullname: 'RISE System Admin',
    });

    expect(parseCliKeyValues(['--db=ielts_lms_test', '--force', '--no-backup'])).toEqual({
      db: 'ielts_lms_test',
      force: 'true',
      'no-backup': 'true',
    });
  });

  it('eliminates drifted schema field names in clean-database.ts and seed.ts', () => {
    const cleanContent = fs.readFileSync(path.resolve(__dirname, 'clean-database.ts'), 'utf-8');
    expect(cleanContent).not.toContain('instructorId');
    expect(cleanContent).toContain('teacherId');
    expect(cleanContent).toContain('scanStream');
    expect(cleanContent).toContain('buildRedisConnectionOptions');

    const seedContent = fs.readFileSync(path.resolve(__dirname, '../seed/seed.ts'), 'utf-8');
    expect(seedContent).not.toContain('enrolledAt:');
    expect(seedContent).toContain('joinedAt:');
    expect(seedContent).not.toContain("passageId: 'passage-bees-1'");
    expect(seedContent).not.toContain("const passageId = 'passage-bees-1'");
    expect(seedContent).not.toContain('durationMinutes:');
  });
});
