import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as readline from 'readline';
import * as fs from 'fs';
import * as path from 'path';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import configuration from '../../config/configuration';
import { buildRedisConnectionOptions } from '../../config/redis.util';
import { QUEUE_NAMES } from '../../common/constants';
import { applyDnsServersOverride } from '../dns-resolver';
import {
  deleteGridFsFilesByIds,
  dropGridFsCollections,
  parseCliKeyValues,
  redactMongoCredentials,
  registerAllScriptModels,
  replaceMongoUriDbName,
} from './script-models.util';

dotenv.config();

const MONGODB_URI =
  process.env.MONGODB_URI ||
  'mongodb://localhost:27018/ielts_lms?replicaSet=rs0&directConnection=true';

const ALLOWED_DESTRUCTIVE_DB_NAMES = new Set([
  'ielts_lms',
  'ielts_lms_dev',
  'ielts_lms_development',
  'ielts_lms_test',
  'ielts_lms_e2e',
  'ielts_lms_local',
]);

function ask(query: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(query, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

function parseCliArgs(): {
  isForce: boolean;
  isDemoOnly: boolean;
  noBackup: boolean;
  targetDb?: string;
} {
  const parsed = parseCliKeyValues(process.argv.slice(2));
  return {
    isForce: parsed.force === 'true' || parsed.f === 'true',
    isDemoOnly: parsed['demo-only'] === 'true',
    noBackup: parsed['no-backup'] === 'true',
    targetDb: parsed.db?.trim() || undefined,
  };
}

async function drainPrefixedBullMqKeys(): Promise<void> {
  const configService = new ConfigService(configuration());
  const redisConnOpts = buildRedisConnectionOptions(configService);
  const rawKeyPrefix = (configService.get<string>('redis.keyPrefix') || 'bull').replace(/:+$/, '');
  const patterns = Array.from(
    new Set([
      `${rawKeyPrefix}:bull:*`,
      ...Object.values(QUEUE_NAMES).map((queueName) => `${rawKeyPrefix}:${queueName}:*`),
      'bull:*',
    ]),
  );

  const redis = new Redis({
    ...(redisConnOpts as any),
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    lazyConnect: true,
  });

  await redis.connect();
  try {
    let deletedCount = 0;
    for (const pattern of patterns) {
      await new Promise<void>((resolve, reject) => {
        const stream = redis.scanStream({ match: pattern, count: 100 });
        stream.on('data', (batch: string[]) => {
          if (Array.isArray(batch) && batch.length > 0) {
            stream.pause();
            redis
              .unlink(...batch)
              .then((removed) => {
                deletedCount += removed || batch.length;
                stream.resume();
              })
              .catch(reject);
          }
        });
        stream.on('end', () => resolve());
        stream.on('error', (err) => reject(err));
      });
    }

    if (deletedCount > 0) {
      console.log(
        `🧹 Cleared ${deletedCount} BullMQ queue keys from Redis via non-blocking scanStream (prefix="${rawKeyPrefix}").`,
      );
    }
  } finally {
    await redis.quit();
  }
}

async function run() {
  console.log('===============================================================');
  console.log('🧹 WEB-IELTS SAFE DATABASE CLEANUP & ISOLATION UTILITY');
  console.log('===============================================================');

  applyDnsServersOverride();

  const cli = parseCliArgs();

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. EARLY MULTI-TIER SAFETY GUARDS (Before connecting)
  // ─────────────────────────────────────────────────────────────────────────────
  const nodeEnv = (process.env.NODE_ENV || 'development').toLowerCase();
  if (nodeEnv === 'production') {
    console.error(
      '⛔ FATAL SAFETY GUARD: Database cleanup is strictly forbidden in production (NODE_ENV=production).',
    );
    process.exit(1);
  }

  const targetUri = cli.targetDb ? replaceMongoUriDbName(MONGODB_URI, cli.targetDb) : MONGODB_URI;

  // Connect to MongoDB
  await mongoose.connect(targetUri);
  const dbName = (
    mongoose.connection.db?.databaseName ||
    mongoose.connection.name ||
    ''
  ).toLowerCase();
  const host = mongoose.connection.host || '';

  console.log(
    `📡 Connected to MongoDB: database="${dbName}", host="${host}" (${redactMongoCredentials(targetUri)})`,
  );

  if (/(prod|production|live|staging|uat|release)/i.test(dbName)) {
    console.error(
      `⛔ FATAL SAFETY GUARD: Database name "${dbName}" matches protected keywords (prod/staging/live/uat/release). Cleanup forbidden.`,
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  const customAllowed = process.env.CUSTOM_ALLOWED_DESTRUCTIVE_DB
    ? process.env.CUSTOM_ALLOWED_DESTRUCTIVE_DB.toLowerCase()
    : null;
  const isAllowlisted =
    ALLOWED_DESTRUCTIVE_DB_NAMES.has(dbName) || (customAllowed && customAllowed === dbName);
  if (!isAllowlisted) {
    console.error(
      `⛔ FATAL SAFETY GUARD: Database "${dbName}" is NOT in the allowlist of authorized development databases: [${Array.from(ALLOWED_DESTRUCTIVE_DB_NAMES).join(', ')}].`,
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  const isLocalhost =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'mongodb';
  if (!isLocalhost && !process.env.ALLOW_REMOTE_DESTRUCTIVE_SEED) {
    console.error(
      `⛔ FATAL SAFETY GUARD: Host "${host}" is not local loopback. Set ALLOW_REMOTE_DESTRUCTIVE_SEED=true to override.`,
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. MODEL REGISTRATIONS (All 25 Mongoose schemas)
  // ─────────────────────────────────────────────────────────────────────────────
  const models = registerAllScriptModels(mongoose);

  // Inspect current document counts
  console.log('\n📊 Current Database Inspection:');
  const initialCounts: Record<string, number> = {};
  for (const [name, model] of Object.entries(models)) {
    const count = await model.countDocuments().exec();
    initialCounts[name] = count;
    console.log(`   - ${name.padEnd(25)}: ${count} documents`);
  }

  const totalDocuments = Object.values(initialCounts).reduce((a, b) => a + b, 0);
  console.log(`   TOTAL DOCUMENTS         : ${totalDocuments}`);

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. INTERACTIVE CONFIRMATION (UNLESS --force)
  // ─────────────────────────────────────────────────────────────────────────────
  const mode = cli.isDemoOnly
    ? 'DEMO-DATA-ONLY CLEANUP'
    : 'FULL CLEANUP (EMPTY DATABASE FOR CUSTOMER ONBOARDING)';
  console.log(`\nMode: [${mode}]`);

  if (!cli.isForce) {
    const confirmation = await ask(
      `⚠️ Are you sure you want to execute [${mode}] on database "${dbName}"? Type "yes" to proceed: `,
    );
    if (confirmation.toLowerCase() !== 'yes') {
      console.log('❌ Cleanup aborted by user.');
      await mongoose.disconnect();
      process.exit(0);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. AUTOMATIC BACKUP CREATION
  // ─────────────────────────────────────────────────────────────────────────────
  if (!cli.noBackup && totalDocuments > 0) {
    console.log('\n💾 Creating automated pre-cleanup backup...');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.resolve(__dirname, '../../../backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    const backupPath = path.join(backupDir, `backup-${dbName}-${timestamp}.json`);

    const dump: Record<string, unknown[]> = {};
    for (const [name, model] of Object.entries(models)) {
      dump[name] = await model.find({}).lean().exec();
    }

    const payload = {
      createdAt: new Date().toISOString(),
      database: dbName,
      totalDocuments,
      collections: Object.fromEntries(Object.entries(dump).map(([k, v]) => [k, v.length])),
      data: dump,
    };

    fs.writeFileSync(backupPath, JSON.stringify(payload, null, 2), 'utf-8');
    console.log(`✅ Backup successfully saved to: ${backupPath}`);
  } else if (cli.noBackup) {
    console.log('\n⚠️ Backup skipped due to --no-backup flag.');
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. EXECUTE CLEANUP
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n⚡ Performing safe deletion...');

  if (cli.isDemoOnly) {
    // Collect demo user IDs
    const demoUsers = await models.users.find({ email: /@ielts-lms\.local$/i }).lean().exec();
    const demoUserIds = demoUsers.map((u: any) => u._id);
    const demoUserEmails = demoUsers.map((u: any) => u.email);

    console.log(`   Found ${demoUsers.length} demo user accounts to purge.`);

    // Purge student and teacher profiles
    await models.student_profiles.deleteMany({ userId: { $in: demoUserIds } });
    await models.teacher_profiles.deleteMany({ userId: { $in: demoUserIds } });

    // Courses taught or created by demo users (CourseSchema uses teacherId & createdBy)
    const demoCourses = await models.courses
      .find({
        $or: [{ teacherId: { $in: demoUserIds } }, { createdBy: { $in: demoUserIds } }],
      })
      .lean()
      .exec();
    const demoCourseIds = demoCourses.map((c: any) => c._id);

    // CBT ExamTests & DictationExercises created by demo teachers/admins
    const demoExamTests = await models.exam_tests
      .find({ createdBy: { $in: demoUserIds } })
      .select('_id')
      .lean()
      .exec();
    const demoExamTestIds = demoExamTests.map((t: any) => t._id);

    const demoDictationExercises = await models.dictation_exercises
      .find({ createdBy: { $in: demoUserIds } })
      .select('_id')
      .lean()
      .exec();
    const demoDictationIds = demoDictationExercises.map((d: any) => d._id);

    // Delete enrollments (EnrollmentSchema uses studentId), lessons, exercises (ExerciseSchema uses createdBy)
    await models.enrollments.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { courseId: { $in: demoCourseIds } }],
    });
    await models.lessons.deleteMany({ courseId: { $in: demoCourseIds } });
    await models.exercises.deleteMany({ createdBy: { $in: demoUserIds } });

    const demoAssignments = await models.assignments
      .find({
        $or: [{ courseId: { $in: demoCourseIds } }, { assignedBy: { $in: demoUserIds } }],
      })
      .lean()
      .exec();
    const demoAssignmentIds = demoAssignments.map((a: any) => a._id);

    await models.assignments.deleteMany({ _id: { $in: demoAssignmentIds } });
    await models.student_assignments.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { assignmentId: { $in: demoAssignmentIds } }],
    });
    await models.submissions.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { assignmentId: { $in: demoAssignmentIds } }],
    });

    // Purge CBT ExamTests, ExamAttempts, Vocab, Study Daily, Assets & Student Activities
    await models.exam_attempts.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { testId: { $in: demoExamTestIds } }],
    });
    await models.translation_submissions.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { testId: { $in: demoExamTestIds } }],
    });
    await models.passage_vocabs.deleteMany({
      $or: [{ createdBy: { $in: demoUserIds } }, { testId: { $in: demoExamTestIds } }],
    });
    await models.user_vocab_notebooks.deleteMany({
      $or: [{ userId: { $in: demoUserIds } }, { testId: { $in: demoExamTestIds } }],
    });
    await models.student_study_daily.deleteMany({ studentId: { $in: demoUserIds } });
    await models.feedbacks.deleteMany({ reviewedBy: { $in: demoUserIds } });

    const demoAudioAssets = await models.audio_assets
      .find({ uploadedBy: { $in: demoUserIds } })
      .select('gridFsFileId')
      .lean()
      .exec();
    const audioGridFsIds = demoAudioAssets
      .map((a: any) => a.gridFsFileId)
      .filter((id: any) => Boolean(id));
    await deleteGridFsFilesByIds(mongoose.connection.db, 'audio_files', audioGridFsIds);
    await models.audio_assets.deleteMany({ uploadedBy: { $in: demoUserIds } });

    const demoImageAssets = await models.image_assets
      .find({ uploadedBy: { $in: demoUserIds } })
      .select('gridFsFileId')
      .lean()
      .exec();
    const imageGridFsIds = demoImageAssets
      .map((img: any) => img.gridFsFileId)
      .filter((id: any) => Boolean(id));
    await deleteGridFsFilesByIds(mongoose.connection.db, 'image_files', imageGridFsIds);
    await models.image_assets.deleteMany({ uploadedBy: { $in: demoUserIds } });

    await models.exam_tests.deleteMany({ createdBy: { $in: demoUserIds } });
    await models.dictation_progresses.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { exerciseId: { $in: demoDictationIds } }],
    });
    await models.dictation_exercises.deleteMany({ createdBy: { $in: demoUserIds } });
    await models.courses.deleteMany({ _id: { $in: demoCourseIds } });

    await models.extension_requests.deleteMany({
      $or: [{ studentId: { $in: demoUserIds } }, { courseId: { $in: demoCourseIds } }],
    });
    await models.penalty_transactions.deleteMany({ studentId: { $in: demoUserIds } });
    await models.notifications.deleteMany({ userId: { $in: demoUserIds } });
    await models.audit_logs.deleteMany({ actorId: { $in: demoUserIds } });
    await models.email_deliveries.deleteMany({ recipientEmail: { $in: demoUserEmails } });

    // Finally delete demo users
    await models.users.deleteMany({ _id: { $in: demoUserIds } });

    console.log('✅ Demo records successfully deleted.');
  } else {
    // Full clean: wipe all data in all 25 registered collections + GridFS buckets
    for (const [name, model] of Object.entries(models)) {
      await model.deleteMany({});
      console.log(`   ✓ Wiped collection "${name}"`);
    }
    const droppedGridFs = await dropGridFsCollections(mongoose.connection.db);
    if (droppedGridFs.length > 0) {
      console.log(`   ✓ Dropped GridFS collections: ${droppedGridFs.join(', ')}`);
    }
    console.log(`✅ All ${Object.keys(models).length} business collections wiped clean.`);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. CLEAR PREFIXED BULLMQ QUEUES IN REDIS (NON-BLOCKING SCANSTREAM)
  // ─────────────────────────────────────────────────────────────────────────────
  try {
    await drainPrefixedBullMqKeys();
  } catch {
    console.log('ℹ️ Redis connection bypassed or not reachable (BullMQ queues left untouched).');
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. POST-CLEANUP VERIFICATION & INDEX PRESERVATION CHECK
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n🔍 Post-Cleanup Verification:');
  let hasLeak = false;

  for (const [name, model] of Object.entries(models)) {
    const remaining = await model.countDocuments().exec();
    const indexes = await model.collection.indexes();
    const initial = initialCounts[name] || 0;
    const diff = initial - remaining;

    console.log(
      `   ${name.padEnd(25)}: Deleted ${diff.toString().padEnd(4)} | Remaining ${remaining.toString().padEnd(4)} | Verified Indexes: ${indexes.length}`,
    );

    if (!cli.isDemoOnly && remaining > 0) {
      console.error(`   ❌ Collection "${name}" still contains ${remaining} documents!`);
      hasLeak = true;
    }
  }

  if (hasLeak) {
    console.error('\n❌ Cleanup verification failed: some collections were not fully emptied.');
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log('\n✨ Database is clean, indexes preserved, ready for customer onboarding.');
  await mongoose.disconnect();
  process.exit(0);
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in clean-database script:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
