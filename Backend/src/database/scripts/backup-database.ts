import mongoose from 'mongoose';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { applyDnsServersOverride } from '../dns-resolver';
import {
  extractMongoUriDbName,
  parseCliKeyValues,
  redactMongoCredentials,
  registerAllScriptModels,
  replaceMongoUriDbName,
} from './script-models.util';

dotenv.config();

const { EJSON } = mongoose.mongo.BSON;

const DEFAULT_URI =
  process.env.MONGODB_URI ||
  'mongodb://localhost:27018/ielts_lms?replicaSet=rs0&directConnection=true';

function parseCliArgs(): { targetDb?: string; outputPath?: string } {
  const parsed = parseCliKeyValues(process.argv.slice(2));
  return {
    targetDb: parsed.db?.trim() || undefined,
    outputPath: parsed.out?.trim() || undefined,
  };
}

async function run() {
  console.log('===============================================================');
  console.log('💾 WEB-IELTS: BSON EXTENDED-JSON (EJSON) DATABASE BACKUP');
  console.log('===============================================================');

  applyDnsServersOverride();

  const cli = parseCliArgs();
  let uri = DEFAULT_URI;

  if (cli.targetDb) {
    uri = replaceMongoUriDbName(uri, cli.targetDb);
  }

  await mongoose.connect(uri);
  const dbName =
    mongoose.connection.db?.databaseName ||
    mongoose.connection.name ||
    extractMongoUriDbName(uri) ||
    'unknown';
  console.log(`📡 Connected to database "${dbName}" (${redactMongoCredentials(uri)})`);

  const models = registerAllScriptModels(mongoose);

  const dump: Record<string, unknown[]> = {};
  let totalDocuments = 0;

  console.log(
    `\n📦 Exporting ${Object.keys(models).length} collections with strict BSON fidelity...`,
  );
  for (const [name, model] of Object.entries(models)) {
    const docs = await model.find({}).lean().exec();
    dump[name] = docs;
    totalDocuments += docs.length;
    console.log(`   - ${name.padEnd(25)}: ${docs.length.toString().padStart(4)} documents exported`);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.resolve(__dirname, '../../../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const destination = cli.outputPath
    ? path.resolve(cli.outputPath)
    : path.join(backupDir, `backup-${dbName}-${timestamp}.ejson`);

  const payload = {
    metadata: {
      version: '1.1',
      format: 'BSON_EXTENDED_JSON',
      createdAt: new Date().toISOString(),
      database: dbName,
      totalCollections: Object.keys(models).length,
      totalDocuments,
      collections: Object.fromEntries(Object.entries(dump).map(([k, v]) => [k, v.length])),
    },
    data: dump,
  };

  // Serialize with Canonical Extended JSON (relaxed: false guarantees exact BSON types: $oid, $date)
  const ejsonString = EJSON.stringify(payload, undefined, 2, { relaxed: false });
  fs.writeFileSync(destination, ejsonString, 'utf-8');

  console.log('\n===============================================================');
  console.log('✅ Backup successfully created with BSON type preservation!');
  console.log(`   Destination: ${destination}`);
  console.log(`   Total collections: ${Object.keys(models).length}`);
  console.log(`   Total documents: ${totalDocuments}`);
  console.log('===============================================================');

  await mongoose.disconnect();
}

if (require.main === module) {
  run().catch(async (err) => {
    console.error(
      '\n❌ Fatal error in backup-database script:',
      redactMongoCredentials(err instanceof Error ? err.message : String(err)),
    );
    await mongoose.disconnect();
    process.exit(1);
  });
}
