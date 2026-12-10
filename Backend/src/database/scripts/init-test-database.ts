import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import { applyDnsServersOverride } from '../dns-resolver';
import {
  dropGridFsCollections,
  redactMongoCredentials,
  registerAllScriptModels,
  replaceMongoUriDbName,
} from './script-models.util';

dotenv.config();

const TEST_DB_NAME = 'ielts_lms_test';
const MONGODB_HOST = process.env.MONGO_HOST || 'localhost:27018';
const TEST_URI =
  process.env.TEST_MONGODB_URI ||
  (process.env.MONGODB_URI
    ? replaceMongoUriDbName(process.env.MONGODB_URI, TEST_DB_NAME)
    : `mongodb://${MONGODB_HOST}/${TEST_DB_NAME}?replicaSet=rs0&directConnection=true`);

async function run() {
  console.log('===============================================================');
  console.log('🧪 WEB-IELTS: ISOLATED TEST DATABASE INITIALIZATION');
  console.log('===============================================================');
  console.log(
    `📡 Connecting to Test Database: "${TEST_DB_NAME}" (${redactMongoCredentials(TEST_URI)})`,
  );

  applyDnsServersOverride();
  await mongoose.connect(TEST_URI);
  console.log('✅ Connected successfully.');

  const models = registerAllScriptModels(mongoose);

  const isWipe = process.argv.includes('--wipe') || process.argv.includes('--clean');
  if (isWipe) {
    console.log(
      `🧹 Wiping existing test documents across ${Object.keys(models).length} collections in ${TEST_DB_NAME}...`,
    );
    for (const model of Object.values(models)) {
      await model.deleteMany({});
    }
    await dropGridFsCollections(mongoose.connection.db);
  }

  console.log(
    `\n🔧 Synchronizing compound & unique indexes across ${Object.keys(models).length} collections on ${TEST_DB_NAME}...`,
  );
  for (const [name, model] of Object.entries(models)) {
    await model.createIndexes();
    const count = await model.countDocuments();
    const indexes = await model.collection.indexes();
    console.log(`   ✓ ${name.padEnd(25)}: ${count} docs | ${indexes.length} verified indexes`);
  }

  console.log('\n===============================================================');
  console.log('🎉 TEST DATABASE READY & ISOLATED FOR AUTOMATED VERIFICATION');
  console.log('===============================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in test database initialization:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
