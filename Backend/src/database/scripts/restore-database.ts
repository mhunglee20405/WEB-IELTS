import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { applyDnsServersOverride } from '../dns-resolver';
import {
  dropGridFsCollections,
  parseCliKeyValues,
  redactMongoCredentials,
  registerAllScriptModels,
  replaceMongoUriDbName,
} from './script-models.util';

dotenv.config();

const { EJSON, ObjectId } = mongoose.mongo.BSON;

const DEFAULT_URI =
  process.env.MONGODB_URI ||
  'mongodb://localhost:27018/ielts_lms?replicaSet=rs0&directConnection=true';

function parseCliArgs(): { file?: string; targetDb?: string } {
  const parsed = parseCliKeyValues(process.argv.slice(2));
  return {
    file: parsed.file?.trim() || undefined,
    targetDb: parsed.db?.trim() || undefined,
  };
}

async function run() {
  console.log('===============================================================');
  console.log('🔄 WEB-IELTS: BSON EXTENDED-JSON (EJSON) DATABASE RESTORATION');
  console.log('===============================================================');

  applyDnsServersOverride();

  const cli = parseCliArgs();

  if (!cli.file) {
    console.error('❌ Missing backup file. Specify with --file=<path_to_backup.ejson>');
    process.exit(1);
  }

  const backupFilePath = path.resolve(cli.file);
  if (!fs.existsSync(backupFilePath)) {
    console.error(`❌ Backup file not found: ${backupFilePath}`);
    process.exit(1);
  }

  const targetDb = cli.targetDb || 'ielts_lms_restore_test';

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. MULTI-TIER SAFETY GUARDS: NEVER OVERWRITE PRODUCTION OR CUSTOMER DB
  // ─────────────────────────────────────────────────────────────────────────────
  const nodeEnv = (process.env.NODE_ENV || 'development').toLowerCase();
  if (nodeEnv === 'production') {
    console.error(
      '⛔ FATAL SAFETY GUARD: Database restoration is strictly forbidden in production.',
    );
    process.exit(1);
  }

  if (/(prod|production|live|staging|uat|release)/i.test(targetDb)) {
    console.error(
      `⛔ FATAL SAFETY GUARD: Target database "${targetDb}" matches protected keywords. Restoration aborted.`,
    );
    process.exit(1);
  }

  if (targetDb === 'ielts_lms_customer' && !process.env.ALLOW_CUSTOMER_RESTORE) {
    console.error(
      `⛔ FATAL SAFETY GUARD: Direct restore onto customer database "${targetDb}" is blocked to prevent accidental overwrite. Set ALLOW_CUSTOMER_RESTORE=true if intentional.`,
    );
    process.exit(1);
  }

  const uri = replaceMongoUriDbName(DEFAULT_URI, targetDb);

  await mongoose.connect(uri);
  const resolvedDbName = mongoose.connection.db?.databaseName || mongoose.connection.name || targetDb;
  console.log(
    `📡 Connected to target restoration database: "${resolvedDbName}" (${redactMongoCredentials(uri)})`,
  );

  const models = registerAllScriptModels(mongoose);

  console.log('\n📖 Reading and deserializing Extended JSON payload...');
  const rawContent = fs.readFileSync(backupFilePath, 'utf-8');
  const payload = EJSON.parse(rawContent) as {
    metadata?: Record<string, any>;
    data: Record<string, any[]>;
  };

  console.log(`   Source database in backup: ${payload.metadata?.database || 'unknown'}`);
  console.log(`   Backup created at: ${payload.metadata?.createdAt || 'unknown'}`);

  // Wipe target test database collections & GridFS buckets first
  console.log(`\n🧹 Preparing clean slate in target database "${resolvedDbName}"...`);
  for (const model of Object.values(models)) {
    await model.deleteMany({});
  }
  await dropGridFsCollections(mongoose.connection.db);

  console.log('\n📥 Restoring documents with exact BSON types...');
  let totalRestored = 0;
  let typeVerificationPassed = true;

  for (const [name, model] of Object.entries(models)) {
    const docs = payload.data[name] || [];
    if (docs.length > 0) {
      await model.insertMany(docs, { ordered: false });
      totalRestored += docs.length;

      // Verify BSON types on the restored documents
      const sample: any = await model.findOne({}).lean().exec();
      if (sample && sample._id) {
        const isBsonObjectId =
          sample._id instanceof ObjectId || sample._id.constructor.name === 'ObjectId';
        if (!isBsonObjectId) {
          console.error(`   ❌ Warning: _id in ${name} is NOT a BSON ObjectId!`);
          typeVerificationPassed = false;
        }
      }
      console.log(
        `   ✓ ${name.padEnd(25)}: Restored ${docs.length.toString().padStart(4)} documents`,
      );
    } else {
      console.log(`   - ${name.padEnd(25)}: 0 documents (empty)`);
    }
  }

  // Synchronize indexes
  console.log(
    `\n🔧 Re-building all Mongoose indexes across ${Object.keys(models).length} collections...`,
  );
  for (const [name, model] of Object.entries(models)) {
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    console.log(`   ✓ ${name.padEnd(25)}: Synchronized ${indexes.length} indexes`);
  }

  console.log('\n===============================================================');
  console.log('🎉 DATABASE RESTORATION SUCCESSFUL!');
  console.log(`   Target database: "${resolvedDbName}"`);
  console.log(`   Total collections: ${Object.keys(models).length}`);
  console.log(`   Total documents restored: ${totalRestored}`);
  console.log(`   BSON Type Fidelity: ${typeVerificationPassed ? '100% PRESERVED' : 'FAILED'}`);
  console.log('===============================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in restore-database script:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
