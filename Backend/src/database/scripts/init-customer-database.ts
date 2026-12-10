import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import { applyDnsServersOverride } from '../dns-resolver';
import {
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
  console.log('🌟 WEB-IELTS: DEDICATED CUSTOMER DATABASE INITIALIZATION');
  console.log('===============================================================');
  console.log(
    `📡 Connecting to Customer Database: "${CUSTOMER_DB_NAME}" (${redactMongoCredentials(CUSTOMER_URI)})`,
  );

  applyDnsServersOverride();
  await mongoose.connect(CUSTOMER_URI);
  console.log('✅ Connected successfully.');

  const models = registerAllScriptModels(mongoose);

  console.log('\n📊 Baseline Document Counts (Must be 0 across all collections):');
  let totalDocs = 0;
  for (const [name, model] of Object.entries(models)) {
    const count = await model.countDocuments().exec();
    totalDocs += count;
    console.log(`   - ${name.padEnd(25)}: ${count} documents`);
  }

  if (totalDocs > 0) {
    console.warn(
      `⚠️ Warning: Database "${CUSTOMER_DB_NAME}" already contains ${totalDocs} documents.`,
    );
  } else {
    console.log('✅ Confirmed: Customer database is completely clean (0 documents).');
  }

  console.log(
    `\n🔧 Ensuring all ${Object.keys(models).length} Mongoose schemas & indexes are synchronized on customer DB...`,
  );
  for (const [name, model] of Object.entries(models)) {
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    console.log(`   ✓ ${name.padEnd(25)}: ${indexes.length} verified indexes`);
  }

  console.log('\n===============================================================');
  console.log('🎉 CUSTOMER DATABASE READY FOR PRODUCTION ONBOARDING');
  console.log(`   Database: "${CUSTOMER_DB_NAME}"`);
  console.log(`   Total collections: ${Object.keys(models).length}`);
  console.log(`   Total documents: ${totalDocs}`);
  console.log('===============================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in customer database initialization:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
