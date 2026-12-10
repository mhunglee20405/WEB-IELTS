import { spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import * as dotenv from 'dotenv';
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export interface R2BackupConfig {
  mongodbUri: string;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  backupPrefix: string;
  dailyTimeVn: string;
  commandTimeoutMs?: number;
}

export interface RunCommandOptions {
  timeoutMs?: number;
}

export interface BackupRuntimeDeps {
  now?: () => Date;
  tmpDir?: string;
  runCommand?: (bin: string, args: string[], options?: RunCommandOptions) => Promise<void>;
  s3Send?: (command: any) => Promise<any>;
  log?: (msg: string) => void;
}

export interface DailyRetryState {
  vnDate: string | null;
  failures: number;
  lastAttemptMs: number;
}

const MAX_FAILURES_PER_VN_DAY = 5;
const RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const DEFAULT_COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_STDERR_BYTES = 16 * 1024;
const STDERR_HEAD_BYTES = 4 * 1024;
const STDERR_TAIL_BYTES = 11 * 1024;
const MAX_LIST_PAGES = 1000;
const ORPHAN_ARCHIVE_PATTERN = /^ielts-(mongodb|restore)-.*\.archive\.gz$/;

export function redactMongoCredentials(input: string): string {
  if (!input) return input;
  return input.replace(/(mongodb(?:\+srv)?:\/\/)([^/\s?"']+)@/gi, '$1***:***@');
}

export function resolveR2BackupConfig(env: NodeJS.ProcessEnv = process.env): R2BackupConfig {
  const mongodbUri = (env.MONGODB_URI || '').trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  const rawEndpoint = (env.S3_ENDPOINT || '').trim();
  if (!rawEndpoint) {
    throw new Error('Missing required environment variable: S3_ENDPOINT');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawEndpoint);
  } catch {
    throw new Error(`Invalid S3_ENDPOINT URL: ${rawEndpoint}`);
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error(
      `Invalid S3_ENDPOINT protocol "${parsedUrl.protocol}". Only http:// or https:// is allowed.`,
    );
  }

  if (parsedUrl.search || parsedUrl.hash) {
    throw new Error('Invalid S3_ENDPOINT: query parameters and hash fragments are not allowed.');
  }

  if (parsedUrl.pathname && parsedUrl.pathname !== '/') {
    throw new Error(
      `S3_ENDPOINT must not include a bucket path segment (got "${parsedUrl.pathname}"). Use account endpoint only.`,
    );
  }

  const s3Endpoint = rawEndpoint.replace(/\/+$/, '');
  const s3Region = (env.S3_REGION || 'auto').trim() || 'auto';
  const s3Bucket = (env.S3_BUCKET || '').trim();
  const s3AccessKeyId = (env.S3_ACCESS_KEY_ID || '').trim();
  const s3SecretAccessKey = (env.S3_SECRET_ACCESS_KEY || '').trim();

  if (!s3Bucket) throw new Error('Missing required environment variable: S3_BUCKET');
  if (!s3AccessKeyId) throw new Error('Missing required environment variable: S3_ACCESS_KEY_ID');
  if (!s3SecretAccessKey) {
    throw new Error('Missing required environment variable: S3_SECRET_ACCESS_KEY');
  }

  const rawPrefix = (env.BACKUP_PREFIX ?? 'backups/mongodb/')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!rawPrefix || rawPrefix.includes('..') || rawPrefix.includes('\\')) {
    throw new Error(
      'Invalid BACKUP_PREFIX: must be a non-empty relative prefix (e.g. "backups/mongodb/").',
    );
  }
  const backupPrefix = `${rawPrefix}/`;

  const dailyTimeVn = (env.BACKUP_DAILY_TIME_VN || '03:00').trim();
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(dailyTimeVn)) {
    throw new Error(`Invalid BACKUP_DAILY_TIME_VN "${dailyTimeVn}" (expected HH:mm)`);
  }

  const rawTimeout = (env.BACKUP_COMMAND_TIMEOUT_MS || '').trim();
  let commandTimeoutMs = DEFAULT_COMMAND_TIMEOUT_MS;
  if (rawTimeout) {
    const parsedTimeout = Number(rawTimeout);
    if (!Number.isFinite(parsedTimeout) || parsedTimeout <= 0) {
      throw new Error(
        `Invalid BACKUP_COMMAND_TIMEOUT_MS "${rawTimeout}" (expected positive integer milliseconds)`,
      );
    }
    commandTimeoutMs = Math.floor(parsedTimeout);
  }

  return {
    mongodbUri,
    s3Endpoint,
    s3Region,
    s3Bucket,
    s3AccessKeyId,
    s3SecretAccessKey,
    backupPrefix,
    dailyTimeVn,
    commandTimeoutMs,
  };
}

export function getVnDateAndHm(now: Date): { vnDate: string; vnHm: string } {
  // Asia/Ho_Chi_Minh is fixed UTC+07:00 (no DST)
  const vnMs = now.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(vnMs);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const min = String(shifted.getUTCMinutes()).padStart(2, '0');
  return {
    vnDate: `${yyyy}-${mm}-${dd}`,
    vnHm: `${hh}:${min}`,
  };
}

export function shouldTriggerDailyVnBackup(
  now: Date,
  targetHm: string,
  lastCompletedVnDate: string | null,
): { shouldRun: boolean; vnDate: string } {
  const { vnDate, vnHm } = getVnDateAndHm(now);
  if (lastCompletedVnDate === vnDate) {
    return { shouldRun: false, vnDate };
  }
  return {
    shouldRun: vnHm >= targetHm,
    vnDate,
  };
}

export function evaluateBackupRetryBudget(
  now: Date,
  currentVnDate: string,
  state: DailyRetryState,
): boolean {
  if (state.vnDate !== currentVnDate || state.failures === 0) {
    return true;
  }
  if (state.failures >= MAX_FAILURES_PER_VN_DAY) {
    return false;
  }
  return now.getTime() - state.lastAttemptMs >= RETRY_COOLDOWN_MS;
}

export function createR2S3Client(config: R2BackupConfig): S3Client {
  return new S3Client({
    region: config.s3Region,
    endpoint: config.s3Endpoint,
    credentials: {
      accessKeyId: config.s3AccessKeyId,
      secretAccessKey: config.s3SecretAccessKey,
    },
    forcePathStyle: true,
    // Required for Cloudflare R2 compatibility with @aws-sdk/client-s3 >= 3.729+
    // (disables default aws-chunked STREAMING-UNSIGNED-PAYLOAD-TRAILER CRC32 trailers)
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function defaultRunCommand(
  bin: string,
  args: string[],
  options: RunCommandOptions = {},
): Promise<void> {
  const timeoutMs =
    options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_COMMAND_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let totalStderrBytes = 0;
    let fullBuffer: Buffer = Buffer.alloc(0);
    let headBuffer: Buffer | null = null;
    let tailBuffer: Buffer = Buffer.alloc(0);
    let settled = false;

    const formatStderr = (): string => {
      const raw =
        headBuffer === null
          ? fullBuffer.toString('utf-8')
          : `${headBuffer.toString('utf-8')}\n...[stderr truncated]...\n${tailBuffer.toString('utf-8')}`;
      return redactMongoCredentials(raw);
    };

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore kill error if already exited
      }
      const forceKillTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }, 5_000);
      forceKillTimer.unref();

      const details = formatStderr().trim();
      finish(
        new Error(
          details
            ? `${bin} timed out after ${timeoutMs}ms: ${details}`
            : `${bin} timed out after ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);

    child.stderr.on('data', (chunk: Buffer) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      totalStderrBytes += buf.length;

      if (headBuffer === null) {
        const combined = Buffer.concat([fullBuffer, buf]);
        if (combined.length <= MAX_STDERR_BYTES) {
          fullBuffer = combined;
        } else {
          headBuffer = combined.subarray(0, STDERR_HEAD_BYTES);
          tailBuffer = combined.subarray(-STDERR_TAIL_BYTES);
          fullBuffer = Buffer.alloc(0);
        }
      } else {
        const combinedTail = Buffer.concat([tailBuffer, buf]);
        tailBuffer =
          combinedTail.length > STDERR_TAIL_BYTES
            ? combinedTail.subarray(-STDERR_TAIL_BYTES)
            : combinedTail;
      }
    });

    child.on('error', (err) => {
      finish(new Error(redactMongoCredentials(err.message)));
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish();
      } else {
        finish(
          new Error(
            `${bin} exited with code ${code}${totalStderrBytes > 0 ? `: ${formatStderr().trim()}` : ''}`,
          ),
        );
      }
    });
  });
}

function safeUnlink(filePath: string): void {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Best-effort cleanup
  }
}

export function sweepOrphanedTempArchives(
  tmpDir: string = os.tmpdir(),
  log: (msg: string) => void = (msg: string) => console.log(msg),
): number {
  let removed = 0;
  try {
    if (!tmpDir || !fs.existsSync(tmpDir)) {
      return 0;
    }
    for (const entry of fs.readdirSync(tmpDir)) {
      if (ORPHAN_ARCHIVE_PATTERN.test(entry)) {
        const fullPath = path.join(tmpDir, entry);
        try {
          fs.unlinkSync(fullPath);
          removed += 1;
        } catch {
          // Best-effort cleanup per file
        }
      }
    }
    if (removed > 0) {
      log(`[r2-backup] Swept ${removed} orphaned temporary archive(s) from ${tmpDir}`);
    }
  } catch {
    // Best-effort directory scan
  }
  return removed;
}

export async function runBackupOnce(
  config: R2BackupConfig,
  deps: BackupRuntimeDeps = {},
): Promise<{ key: string; sizeBytes: number }> {
  const nowFn = deps.now ?? (() => new Date());
  const tmpDir = deps.tmpDir ?? os.tmpdir();
  const runCommand = deps.runCommand ?? defaultRunCommand;
  const log = deps.log ?? ((msg: string) => console.log(msg));

  let ownClient: S3Client | null = null;
  const s3Send =
    deps.s3Send ??
    ((cmd: any) => {
      ownClient = ownClient ?? createR2S3Client(config);
      return ownClient.send(cmd);
    });

  const timestamp = nowFn().toISOString().replace(/[:.]/g, '-');
  const tmpFile = path.join(tmpDir, `ielts-mongodb-${timestamp}-${process.pid}.archive.gz`);
  const objectKey = `${config.backupPrefix}ielts-lms-${timestamp}.archive.gz`;
  let readStream: fs.ReadStream | null = null;

  try {
    log(`[r2-backup] Starting mongodump -> ${tmpFile}`);
    await runCommand(
      'mongodump',
      [`--uri=${config.mongodbUri}`, `--archive=${tmpFile}`, '--gzip'],
      { timeoutMs: config.commandTimeoutMs },
    );

    const stat = fs.statSync(tmpFile);
    log(`[r2-backup] Uploading ${stat.size} bytes -> s3://${config.s3Bucket}/${objectKey}`);

    readStream = fs.createReadStream(tmpFile);
    readStream.on('error', () => {
      // Handled via S3 send promise / stream teardown
    });
    await s3Send(
      new PutObjectCommand({
        Bucket: config.s3Bucket,
        Key: objectKey,
        Body: readStream,
        ContentLength: stat.size,
        ContentType: 'application/gzip',
      }),
    );

    log(`[r2-backup] Backup completed: ${objectKey} (${stat.size} bytes)`);
    return { key: objectKey, sizeBytes: stat.size };
  } catch (err: any) {
    if (err instanceof Error) {
      err.message = redactMongoCredentials(err.message);
    }
    throw err;
  } finally {
    if (readStream) {
      const streamRef = readStream;
      streamRef.destroy();
      if (!streamRef.closed) {
        await new Promise<void>((resolve) => {
          streamRef.once('close', () => resolve());
        });
      }
    }
    safeUnlink(tmpFile);
    if (ownClient) {
      (ownClient as S3Client).destroy();
    }
  }
}

export async function listBackupsFromR2(
  config: R2BackupConfig,
  deps: BackupRuntimeDeps = {},
): Promise<Array<{ key: string; sizeBytes: number; lastModified?: string }>> {
  let ownClient: S3Client | null = null;
  const s3Send =
    deps.s3Send ??
    ((cmd: any) => {
      ownClient = ownClient ?? createR2S3Client(config);
      return ownClient.send(cmd);
    });

  try {
    const rawContents: any[] = [];
    let continuationToken: string | undefined;
    let page = 0;

    while (page < MAX_LIST_PAGES) {
      page += 1;
      const resp = await s3Send(
        new ListObjectsV2Command({
          Bucket: config.s3Bucket,
          Prefix: config.backupPrefix,
          ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
        }),
      );

      if (Array.isArray(resp.Contents)) {
        rawContents.push(...resp.Contents);
      }

      if (
        resp.IsTruncated &&
        typeof resp.NextContinuationToken === 'string' &&
        resp.NextContinuationToken.length > 0 &&
        resp.NextContinuationToken !== continuationToken
      ) {
        continuationToken = resp.NextContinuationToken;
      } else {
        break;
      }
    }

    const items = rawContents
      .filter((obj: any) => typeof obj.Key === 'string' && obj.Key.endsWith('.archive.gz'))
      .map((obj: any) => ({
        key: obj.Key as string,
        sizeBytes: Number(obj.Size || 0),
        lastModified: obj.LastModified ? new Date(obj.LastModified).toISOString() : undefined,
      }))
      .sort((a: { key: string; lastModified?: string }, b: { key: string; lastModified?: string }) =>
        (b.lastModified || b.key).localeCompare(a.lastModified || a.key),
      );

    return items;
  } finally {
    if (ownClient) {
      (ownClient as S3Client).destroy();
    }
  }
}

export async function restoreBackupFromR2(
  options: { key: string; confirmRestore: boolean },
  config: R2BackupConfig,
  deps: BackupRuntimeDeps = {},
): Promise<void> {
  if (!options.confirmRestore) {
    throw new Error(
      'Safety guard: Destructive database restore requires explicit --confirm-restore flag.',
    );
  }

  const key = (options.key || '').trim();
  if (!key || key.includes('..') || key.includes('\\') || !key.startsWith(config.backupPrefix)) {
    throw new Error(
      `Invalid backup key "${key}". Key must start with "${config.backupPrefix}" without path traversal.`,
    );
  }
  if (!key.endsWith('.archive.gz')) {
    throw new Error(`Invalid backup key "${key}". Expected a ".archive.gz" backup archive.`);
  }

  const tmpDir = deps.tmpDir ?? os.tmpdir();
  const runCommand = deps.runCommand ?? defaultRunCommand;
  const log = deps.log ?? ((msg: string) => console.log(msg));

  let ownClient: S3Client | null = null;
  const s3Send =
    deps.s3Send ??
    ((cmd: any) => {
      ownClient = ownClient ?? createR2S3Client(config);
      return ownClient.send(cmd);
    });

  const tmpFile = path.join(tmpDir, `ielts-restore-${Date.now()}-${process.pid}.archive.gz`);
  let bodyStream: Readable | null = null;

  try {
    log(`[r2-backup] Downloading s3://${config.s3Bucket}/${key} -> ${tmpFile}`);
    const resp = await s3Send(
      new GetObjectCommand({
        Bucket: config.s3Bucket,
        Key: key,
      }),
    );

    if (!resp.Body) {
      throw new Error(`Empty body returned from R2 for key "${key}"`);
    }

    bodyStream = resp.Body as Readable;
    const writeStream = fs.createWriteStream(tmpFile);
    await pipeline(bodyStream, writeStream);
    bodyStream = null;

    log(`[r2-backup] Running mongorestore --drop --gzip from ${tmpFile}`);
    await runCommand(
      'mongorestore',
      [`--uri=${config.mongodbUri}`, `--archive=${tmpFile}`, '--gzip', '--drop'],
      { timeoutMs: config.commandTimeoutMs },
    );

    log(`[r2-backup] Database restore from "${key}" completed successfully.`);
  } catch (err: any) {
    if (err instanceof Error) {
      err.message = redactMongoCredentials(err.message);
    }
    throw err;
  } finally {
    if (bodyStream && typeof (bodyStream as any).destroy === 'function') {
      try {
        (bodyStream as any).destroy();
      } catch {
        // Best-effort stream teardown
      }
    }
    safeUnlink(tmpFile);
    if (ownClient) {
      (ownClient as S3Client).destroy();
    }
  }
}

function doesBackupMatchVnDate(
  item: { key: string; lastModified?: string },
  targetVnDate: string,
): boolean {
  if (item.lastModified) {
    const parsedModified = new Date(item.lastModified);
    if (!Number.isNaN(parsedModified.getTime())) {
      return getVnDateAndHm(parsedModified).vnDate === targetVnDate;
    }
  }

  const isoKeyMatch = item.key.match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
  if (isoKeyMatch) {
    const parsedKeyDate = new Date(
      `${isoKeyMatch[1]}T${isoKeyMatch[2]}:${isoKeyMatch[3]}:${isoKeyMatch[4]}.${isoKeyMatch[5]}Z`,
    );
    if (!Number.isNaN(parsedKeyDate.getTime())) {
      return getVnDateAndHm(parsedKeyDate).vnDate === targetVnDate;
    }
  }

  return item.key.includes(targetVnDate);
}

export async function resolveInitialCompletedVnDate(
  config: R2BackupConfig,
  env: NodeJS.ProcessEnv = process.env,
  deps: BackupRuntimeDeps = {},
): Promise<string | null> {
  if (env.BACKUP_ON_STARTUP === 'true') {
    return null;
  }

  const nowFn = deps.now ?? (() => new Date());
  const log = deps.log ?? ((msg: string) => console.log(msg));
  const initialVn = getVnDateAndHm(nowFn());

  if (initialVn.vnHm < config.dailyTimeVn) {
    return null;
  }

  try {
    const backups = await listBackupsFromR2(config, deps);
    const hasTodayBackup = backups.some((item) => doesBackupMatchVnDate(item, initialVn.vnDate));
    if (hasTodayBackup) {
      log(
        `[r2-backup] Verified existing R2 backup for VN date ${initialVn.vnDate}; next scheduled run on following day.`,
      );
      return initialVn.vnDate;
    }
    log(
      `[r2-backup] No R2 backup found yet for VN date ${initialVn.vnDate} (current VN time ${initialVn.vnHm} >= ${config.dailyTimeVn}); triggering catch-up backup.`,
    );
    return null;
  } catch (err: any) {
    const safeMsg = redactMongoCredentials(err instanceof Error ? err.message : String(err));
    log(
      `[r2-backup] Warning: unable to verify existing R2 backups on startup (${safeMsg}); allowing catch-up check.`,
    );
    return null;
  }
}

export function parseR2BackupCliArgs(args: string[]): {
  subcommand: string;
  key: string;
  confirmRestore: boolean;
} {
  const subcommand = (args[0] || 'backup').trim();
  let key = '';
  let confirmRestore = false;

  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--confirm-restore') {
      confirmRestore = true;
    } else if (arg.startsWith('--key=')) {
      key = arg.slice('--key='.length).trim();
    } else if (arg === '--key') {
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        key = next.trim();
        i += 1;
      }
    }
  }

  return { subcommand, key, confirmRestore };
}

async function runDaemon(config: R2BackupConfig): Promise<void> {
  console.log(
    `[r2-backup] Scheduler daemon started (daily schedule: ${config.dailyTimeVn} Asia/Ho_Chi_Minh, bucket: ${config.s3Bucket}, prefix: ${config.backupPrefix})`,
  );

  sweepOrphanedTempArchives();
  let lastCompletedVnDate: string | null = await resolveInitialCompletedVnDate(config, process.env);

  const retryState: DailyRetryState = {
    vnDate: null,
    failures: 0,
    lastAttemptMs: 0,
  };

  let stopping = false;
  let activeRunPromise: Promise<void> | null = null;

  const tick = async () => {
    if (stopping || activeRunPromise) return;
    const now = new Date();
    const check = shouldTriggerDailyVnBackup(now, config.dailyTimeVn, lastCompletedVnDate);
    if (!check.shouldRun) return;
    if (!evaluateBackupRetryBudget(now, check.vnDate, retryState)) return;

    activeRunPromise = (async () => {
      try {
        await runBackupOnce(config);
        lastCompletedVnDate = check.vnDate;
        retryState.vnDate = check.vnDate;
        retryState.failures = 0;
        retryState.lastAttemptMs = Date.now();
      } catch (err) {
        if (retryState.vnDate !== check.vnDate) {
          retryState.vnDate = check.vnDate;
          retryState.failures = 1;
        } else {
          retryState.failures += 1;
        }
        retryState.lastAttemptMs = Date.now();
        const safeErr = redactMongoCredentials(err instanceof Error ? err.message : String(err));
        console.error(
          `[r2-backup] Scheduled backup failed (attempt ${retryState.failures}/${MAX_FAILURES_PER_VN_DAY} for ${check.vnDate}, cooldown 15m): ${safeErr}`,
        );
      } finally {
        activeRunPromise = null;
      }
    })();

    await activeRunPromise;
  };

  const timer = setInterval(() => {
    void tick();
  }, 60_000);

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    console.log(`[r2-backup] Received ${signal}, waiting for in-flight backup cleanup...`);
    if (activeRunPromise) {
      await activeRunPromise;
    }
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  await tick();
}

async function main(): Promise<void> {
  dotenv.config();
  const cli = parseR2BackupCliArgs(process.argv.slice(2));
  const config = resolveR2BackupConfig(process.env);

  if (cli.subcommand === 'daemon') {
    await runDaemon(config);
    return;
  }

  if (cli.subcommand === 'backup') {
    await runBackupOnce(config);
    return;
  }

  if (cli.subcommand === 'list') {
    const items = await listBackupsFromR2(config);
    if (items.length === 0) {
      console.log(
        `[r2-backup] No backups found under s3://${config.s3Bucket}/${config.backupPrefix}`,
      );
      return;
    }
    for (const item of items) {
      console.log(`${item.lastModified || 'unknown-date'}\t${item.sizeBytes} bytes\t${item.key}`);
    }
    return;
  }

  if (cli.subcommand === 'restore') {
    await restoreBackupFromR2({ key: cli.key, confirmRestore: cli.confirmRestore }, config);
    return;
  }

  throw new Error(
    `Unknown r2-backup command "${cli.subcommand}". Valid commands: backup | daemon | list | restore --key=<key> --confirm-restore`,
  );
}

if (require.main === module) {
  main().catch((err) => {
    const safeMsg = redactMongoCredentials(err instanceof Error ? err.message : String(err));
    console.error('[r2-backup] Fatal error:', safeMsg);
    process.exit(1);
  });
}
