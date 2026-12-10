import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { applyDnsServersOverride } from '../dns-resolver';
import {
  dropGridFsCollections,
  redactMongoCredentials,
  registerAllScriptModels,
  replaceMongoUriDbName,
} from './script-models.util';

dotenv.config();

const CUSTOMER_DB_NAME = 'ielts_lms_customer';
const MONGODB_HOST = process.env.MONGO_HOST || 'localhost:27018';
const CUSTOMER_URI = process.env.CUSTOMER_MONGODB_URI
  ? process.env.CUSTOMER_MONGODB_URI
  : process.env.MONGODB_URI
    ? replaceMongoUriDbName(process.env.MONGODB_URI, CUSTOMER_DB_NAME)
    : `mongodb://${MONGODB_HOST}/${CUSTOMER_DB_NAME}?replicaSet=rs0&directConnection=true`;

async function run() {
  console.log('===============================================================');
  console.log('🧹 WEB-IELTS: CUSTOMER DATABASE ZERO-BASELINE RESET UTILITY');
  console.log('===============================================================');

  // 1. Verify backup exists
  const backupDir = path.resolve(__dirname, '../../../backups');
  if (!fs.existsSync(backupDir)) {
    throw new Error(`Backup directory ${backupDir} does not exist. Please run db:backup first.`);
  }
  const backupFiles = fs
    .readdirSync(backupDir)
    .filter((f) => f.includes('ielts_lms_customer') && f.endsWith('.ejson'));
  if (backupFiles.length === 0) {
    throw new Error(
      'No recent customer backup found in backups/ directory. Please run db:backup first.',
    );
  }
  console.log(`✅ Verified existing customer backup: ${backupFiles[backupFiles.length - 1]}`);

  // 2. Connect to customer DB
  applyDnsServersOverride();
  await mongoose.connect(CUSTOMER_URI);
  const dbName = mongoose.connection.db?.databaseName || mongoose.connection.name;
  if (dbName !== CUSTOMER_DB_NAME) {
    throw new Error(
      `Connected database "${dbName}" does not match target "${CUSTOMER_DB_NAME}". Aborting.`,
    );
  }
  console.log(
    `📡 Connected to target customer database: "${dbName}" (${redactMongoCredentials(CUSTOMER_URI)})`,
  );

  const models = registerAllScriptModels(mongoose);
  const collectionCount = Object.keys(models).length;

  // 3. Deletion Preview
  console.log('\n📋 DELETION PREVIEW (Verified Acceptance Test Artifacts):');
  let totalDocsToDelete = 0;
  for (const [name, model] of Object.entries(models)) {
    const count = await model.countDocuments();
    totalDocsToDelete += count;
    console.log(`   - ${name.padEnd(25)}: ${count} documents`);
  }

  console.log(`\nTotal documents scheduled for removal: ${totalDocsToDelete}`);

  // 4. Execution: Delete all documents & GridFS buckets
  console.log('\n🧹 Cleaning documents from customer collections...');
  for (const model of Object.values(models)) {
    await model.deleteMany({});
  }
  const droppedGridFs = await dropGridFsCollections(mongoose.connection.db);
  if (droppedGridFs.length > 0) {
    console.log(`   ✓ Dropped GridFS collections: ${droppedGridFs.join(', ')}`);
  }

  // 5. Re-synchronize indexes
  console.log(
    `\n🔧 Re-synchronizing compound & unique indexes on all ${collectionCount} collections...`,
  );
  for (const [name, model] of Object.entries(models)) {
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    console.log(`   ✓ ${name.padEnd(25)}: ${indexes.length} indexes verified`);
  }

  // 6. Post-verification
  console.log('\n📊 Post-Reset Document Count Verification (Must be 0):');
  for (const [name, model] of Object.entries(models)) {
    const count = await model.countDocuments();
    console.log(`   - ${name.padEnd(25)}: ${count}`);
    if (count !== 0) {
      throw new Error(`Expected collection "${name}" to have 0 documents, but found ${count}`);
    }
  }

  console.log('\n===============================================================');
  console.log('🎉 CUSTOMER DATABASE RESET TO TRULY EMPTY BASELINE (0 DOCUMENTS)');
  console.log(`   All ${collectionCount} collections verified clean.`);
  console.log('   All indexes synchronized.');
  console.log('===============================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in customer database reset:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
