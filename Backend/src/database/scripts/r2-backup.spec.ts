import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Readable } from 'stream';
import * as r2BackupModule from './r2-backup';
import {
  createR2S3Client,
  evaluateBackupRetryBudget,
  listBackupsFromR2,
  resolveR2BackupConfig,
  restoreBackupFromR2,
  runBackupOnce,
  shouldTriggerDailyVnBackup,
} from './r2-backup';

describe('r2-backup CLI & scheduler', () => {
  const validEnv: NodeJS.ProcessEnv = {
    MONGODB_URI: 'mongodb://ielts_app:secret@mongodb:27017/ielts_lms_prod?replicaSet=rs0',
    S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com/',
    S3_REGION: 'auto',
    S3_BUCKET: 'rise-ielts-prod-media',
    S3_ACCESS_KEY_ID: 'r2-access-key',
    S3_SECRET_ACCESS_KEY: 'r2-secret-key',
    BACKUP_PREFIX: 'backups/mongodb/',
    BACKUP_DAILY_TIME_VN: '03:00',
  };

  describe('resolveR2BackupConfig', () => {
    it('normalizes trailing slash on S3_ENDPOINT and defaults prefix & daily schedule', () => {
      const cfg = resolveR2BackupConfig(validEnv);
      expect(cfg.s3Endpoint).toBe('https://acct123.r2.cloudflarestorage.com');
      expect(cfg.s3Bucket).toBe('rise-ielts-prod-media');
      expect(cfg.s3Region).toBe('auto');
      expect(cfg.backupPrefix).toBe('backups/mongodb/');
      expect(cfg.dailyTimeVn).toBe('03:00');
    });

    it('rejects missing required credentials or MONGODB_URI', () => {
      expect(() => resolveR2BackupConfig({ ...validEnv, S3_SECRET_ACCESS_KEY: '' })).toThrow(
        /S3_SECRET_ACCESS_KEY/i,
      );
      expect(() => resolveR2BackupConfig({ ...validEnv, MONGODB_URI: '' })).toThrow(
        /MONGODB_URI/i,
      );
    });

    it('rejects S3_ENDPOINT containing a bucket pathname segment', () => {
      expect(() =>
        resolveR2BackupConfig({
          ...validEnv,
          S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com/rise-ielts-prod-media',
        }),
      ).toThrow(/S3_ENDPOINT.*path/i);
    });

    it('rejects non-HTTP(S) S3_ENDPOINT protocols, query/hash params, and empty root BACKUP_PREFIX', () => {
      expect(() =>
        resolveR2BackupConfig({ ...validEnv, S3_ENDPOINT: 'ftp://acct123.r2.cloudflarestorage.com' }),
      ).toThrow(/S3_ENDPOINT.*http/i);
      expect(() =>
        resolveR2BackupConfig({
          ...validEnv,
          S3_ENDPOINT: 'https://acct123.r2.cloudflarestorage.com?foo=bar',
        }),
      ).toThrow(/S3_ENDPOINT/i);
      expect(() => resolveR2BackupConfig({ ...validEnv, BACKUP_PREFIX: '/' })).toThrow(
        /BACKUP_PREFIX/i,
      );
    });

    it('configures S3Client with WHEN_REQUIRED checksum flags for Cloudflare R2 streaming compatibility', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      const client = createR2S3Client(cfg);
      try {
        expect(await client.config.requestChecksumCalculation()).toBe('WHEN_REQUIRED');
        expect(await client.config.responseChecksumValidation()).toBe('WHEN_REQUIRED');
      } finally {
        client.destroy();
      }
    });
  });

  describe('evaluateBackupRetryBudget', () => {
    it('enforces 15-minute retry cooldown and max 5 failed attempts per VN calendar day', () => {
      const t0 = new Date('2026-12-09T20:00:00.000Z'); // 2026-12-10 03:00 ICT
      expect(
        evaluateBackupRetryBudget(t0, '2026-12-10', { vnDate: '2026-12-10', failures: 1, lastAttemptMs: t0.getTime() - 60_000 }),
      ).toBe(false);
      expect(
        evaluateBackupRetryBudget(t0, '2026-12-10', { vnDate: '2026-12-10', failures: 1, lastAttemptMs: t0.getTime() - 15 * 60_000 }),
      ).toBe(true);
      expect(
        evaluateBackupRetryBudget(t0, '2026-12-10', { vnDate: '2026-12-10', failures: 5, lastAttemptMs: t0.getTime() - 60 * 60_000 }),
      ).toBe(false);
      expect(
        evaluateBackupRetryBudget(t0, '2026-12-11', { vnDate: '2026-12-10', failures: 5, lastAttemptMs: t0.getTime() - 60_000 }),
      ).toBe(true);
    });
  });

  describe('shouldTriggerDailyVnBackup', () => {
    it('does not trigger before target Asia/Ho_Chi_Minh time (02:59+07:00 = 19:59Z prev day)', () => {
      const now = new Date('2026-12-09T19:59:00.000Z'); // 2026-12-10 02:59 ICT
      const res = shouldTriggerDailyVnBackup(now, '03:00', null);
      expect(res).toEqual({ shouldRun: false, vnDate: '2026-12-10' });
    });

    it('triggers once Asia/Ho_Chi_Minh reaches 03:00 and blocks duplicate runs on same VN day', () => {
      const at3am = new Date('2026-12-09T20:00:05.000Z'); // 2026-12-10 03:00:05 ICT
      const first = shouldTriggerDailyVnBackup(at3am, '03:00', '2026-12-09');
      expect(first).toEqual({ shouldRun: true, vnDate: '2026-12-10' });

      const duplicate = shouldTriggerDailyVnBackup(at3am, '03:00', '2026-12-10');
      expect(duplicate).toEqual({ shouldRun: false, vnDate: '2026-12-10' });
    });
  });

  describe('runBackupOnce', () => {
    it('runs mongodump --archive --gzip, uploads to R2, and removes temp archive afterwards', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      let capturedTmpPath = '';
      const sentCommands: any[] = [];

      const result = await runBackupOnce(cfg, {
        now: () => new Date('2026-12-10T20:00:00.000Z'),
        tmpDir: os.tmpdir(),
        runCommand: async (bin, args) => {
          expect(bin).toBe('mongodump');
          const archiveArg = args.find((a) => a.startsWith('--archive='));
          expect(archiveArg).toBeDefined();
          expect(args).toContain('--gzip');
          capturedTmpPath = archiveArg!.replace('--archive=', '');
          fs.writeFileSync(capturedTmpPath, Buffer.from('gzipped-bson-archive-payload'));
        },
        s3Send: async (cmd: any) => {
          sentCommands.push(cmd);
          return {};
        },
      });

      expect(result.key).toBe('backups/mongodb/ielts-lms-2026-12-10T20-00-00-000Z.archive.gz');
      expect(result.sizeBytes).toBeGreaterThan(0);
      expect(sentCommands).toHaveLength(1);
      expect(sentCommands[0].input.Bucket).toBe('rise-ielts-prod-media');
      expect(sentCommands[0].input.Key).toBe(result.key);
      expect(fs.existsSync(capturedTmpPath)).toBe(false);
    });

    it('cleans up temporary archive file even when R2 upload throws', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      let capturedTmpPath = '';

      await expect(
        runBackupOnce(cfg, {
          tmpDir: os.tmpdir(),
          runCommand: async (_bin, args) => {
            capturedTmpPath = args.find((a) => a.startsWith('--archive='))!.replace('--archive=', '');
            fs.writeFileSync(capturedTmpPath, Buffer.from('partial-dump'));
          },
          s3Send: async () => {
            throw new Error('R2 network timeout');
          },
        }),
      ).rejects.toThrow('R2 network timeout');

      expect(capturedTmpPath).not.toBe('');
      expect(fs.existsSync(capturedTmpPath)).toBe(false);
    });
  });

  describe('listBackupsFromR2 & restoreBackupFromR2', () => {
    it('lists backup objects sorted newest-first', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      const items = await listBackupsFromR2(cfg, {
        s3Send: async () => ({
          Contents: [
            {
              Key: 'backups/mongodb/ielts-lms-2026-12-08.archive.gz',
              Size: 1200,
              LastModified: new Date('2026-12-08T20:00:00Z'),
            },
            {
              Key: 'backups/mongodb/ielts-lms-2026-12-10.archive.gz',
              Size: 1500,
              LastModified: new Date('2026-12-10T20:00:00Z'),
            },
          ],
        }),
      });

      expect(items.map((i) => i.key)).toEqual([
        'backups/mongodb/ielts-lms-2026-12-10.archive.gz',
        'backups/mongodb/ielts-lms-2026-12-08.archive.gz',
      ]);
    });

    it('blocks restore without confirmRestore=true or with key outside backupPrefix', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      await expect(
        restoreBackupFromR2(
          { key: 'backups/mongodb/ielts-lms-2026-12-10.archive.gz', confirmRestore: false },
          cfg,
        ),
      ).rejects.toThrow(/--confirm-restore/i);

      await expect(
        restoreBackupFromR2({ key: 'audio/listening.mp3', confirmRestore: true }, cfg),
      ).rejects.toThrow(/backups\/mongodb\//i);

      await expect(
        restoreBackupFromR2({ key: 'backups/mongodb/../secret.archive.gz', confirmRestore: true }, cfg),
      ).rejects.toThrow(/invalid backup key/i);

      await expect(
        restoreBackupFromR2({ key: 'backups/mongodb/not-an-archive.txt', confirmRestore: true }, cfg),
      ).rejects.toThrow(/\.archive\.gz/i);
    });

    it('downloads R2 archive, runs mongorestore --drop, and deletes temp file in finally', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      let restoredTmpPath = '';

      await restoreBackupFromR2(
        { key: 'backups/mongodb/ielts-lms-2026-12-10.archive.gz', confirmRestore: true },
        cfg,
        {
          tmpDir: path.join(os.tmpdir()),
          s3Send: async () => ({
            Body: Readable.from([Buffer.from('archive-bytes')]),
          }),
          runCommand: async (bin, args) => {
            expect(bin).toBe('mongorestore');
            expect(args).toContain('--gzip');
            expect(args).toContain('--drop');
            const archiveArg = args.find((a) => a.startsWith('--archive='))!;
            restoredTmpPath = archiveArg.replace('--archive=', '');
            expect(fs.readFileSync(restoredTmpPath, 'utf-8')).toBe('archive-bytes');
          },
        },
      );

      expect(restoredTmpPath).not.toBe('');
      expect(fs.existsSync(restoredTmpPath)).toBe(false);
    });

    it('paginates listBackupsFromR2 across ContinuationToken pages until IsTruncated is false', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      const tokensSeen: Array<string | undefined> = [];

      const items = await listBackupsFromR2(cfg, {
        s3Send: async (cmd: any) => {
          tokensSeen.push(cmd.input.ContinuationToken);
          if (!cmd.input.ContinuationToken) {
            return {
              IsTruncated: true,
              NextContinuationToken: 'page-2-token',
              Contents: [
                {
                  Key: 'backups/mongodb/ielts-lms-2026-12-08.archive.gz',
                  Size: 1100,
                  LastModified: new Date('2026-12-08T20:00:00Z'),
                },
              ],
            };
          }
          return {
            IsTruncated: false,
            Contents: [
              {
                Key: 'backups/mongodb/ielts-lms-2026-12-11.archive.gz',
                Size: 1600,
                LastModified: new Date('2026-12-11T20:00:00Z'),
              },
            ],
          };
        },
      });

      expect(tokensSeen).toEqual([undefined, 'page-2-token']);
      expect(items.map((i) => i.key)).toEqual([
        'backups/mongodb/ielts-lms-2026-12-11.archive.gz',
        'backups/mongodb/ielts-lms-2026-12-08.archive.gz',
      ]);
    });

    it('destroys resp.Body stream if restore write stream setup fails before pipeline completes', async () => {
      const cfg = resolveR2BackupConfig(validEnv);
      const bodyStream = new Readable({
        read() {
          this.push(Buffer.from('archive-bytes'));
        },
      });
      const destroySpy = jest.spyOn(bodyStream, 'destroy');
      const createWsSpy = jest
        .spyOn(fs, 'createWriteStream')
        .mockImplementationOnce(() => {
          throw new Error('EACCES: synchronous createWriteStream setup failure');
        });

      try {
        await expect(
          restoreBackupFromR2(
            { key: 'backups/mongodb/ielts-lms-2026-12-10.archive.gz', confirmRestore: true },
            cfg,
            {
              tmpDir: os.tmpdir(),
              s3Send: async () => ({ Body: bodyStream }),
              runCommand: async () => {},
            },
          ),
        ).rejects.toThrow(/EACCES/);

        expect(destroySpy).toHaveBeenCalled();
      } finally {
        createWsSpy.mockRestore();
      }
    });
  });

  describe('daemon hardening, CLI args, temp sweep, timeout & credential redaction', () => {
    it('sweeps orphaned ielts-mongodb-*.archive.gz and ielts-restore-*.archive.gz files without touching unrelated files', () => {
      const sweepFn = (r2BackupModule as any).sweepOrphanedTempArchives;
      expect(typeof sweepFn).toBe('function');

      const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r2-sweep-test-'));
      try {
        const orphanDump = path.join(sandboxDir, 'ielts-mongodb-2026-12-09T20-00-00-000Z-999.archive.gz');
        const orphanRestore = path.join(sandboxDir, 'ielts-restore-1700000000-999.archive.gz');
        const keepFile = path.join(sandboxDir, 'unrelated-note.txt');
        fs.writeFileSync(orphanDump, 'orphan1');
        fs.writeFileSync(orphanRestore, 'orphan2');
        fs.writeFileSync(keepFile, 'keep');

        const removed = sweepFn(sandboxDir, () => {});
        expect(removed).toBe(2);
        expect(fs.existsSync(orphanDump)).toBe(false);
        expect(fs.existsSync(orphanRestore)).toBe(false);
        expect(fs.existsSync(keepFile)).toBe(true);
      } finally {
        fs.rmSync(sandboxDir, { recursive: true, force: true });
      }
    });

    it('supports both --key=<val> and --key <val> CLI argument syntax', () => {
      const parseFn = (r2BackupModule as any).parseR2BackupCliArgs;
      expect(typeof parseFn).toBe('function');

      expect(
        parseFn(['restore', '--key=backups/mongodb/a.archive.gz', '--confirm-restore']),
      ).toEqual({
        subcommand: 'restore',
        key: 'backups/mongodb/a.archive.gz',
        confirmRestore: true,
      });

      expect(
        parseFn(['restore', '--key', 'backups/mongodb/b.archive.gz', '--confirm-restore']),
      ).toEqual({
        subcommand: 'restore',
        key: 'backups/mongodb/b.archive.gz',
        confirmRestore: true,
      });
    });

    it('enforces child process timeout, caps stderr to 16KB, and redacts mongodb(+srv):// credentials in errors', async () => {
      const runCmd = (r2BackupModule as any).defaultRunCommand;
      const redactFn = (r2BackupModule as any).redactMongoCredentials;
      expect(typeof runCmd).toBe('function');
      expect(typeof redactFn).toBe('function');

      expect(
        redactFn(
          'failed connecting to mongodb://ielts_app:SuperSecret99@mongodb:27017/ielts and mongodb+srv://admin:Pass123!@cluster0.abc.mongodb.net/prod',
        ),
      ).not.toMatch(/SuperSecret99|Pass123!/);

      // 1. Timeout enforcement
      await expect(
        runCmd(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 80 }),
      ).rejects.toThrow(/timed out/i);

      // 2. 16KB stderr cap + credential redaction on non-zero exit
      let caughtError: Error | null = null;
      try {
        await runCmd(process.execPath, [
          '-e',
          'process.stderr.write("X".repeat(30000) + " mongodb://ielts_app:TopSecretPw@mongodb:27017/ielts_lms"); process.exit(2);',
        ]);
      } catch (err: any) {
        caughtError = err;
      }
      expect(caughtError).toBeTruthy();
      expect(caughtError!.message).not.toContain('TopSecretPw');
      expect(Buffer.byteLength(caughtError!.message, 'utf-8')).toBeLessThanOrEqual(17000);
    });

    it('queries R2 on daemon startup after dailyTimeVn so a 03:00 reboot does not skip today backup unless already uploaded', async () => {
      const resolveInitialFn = (r2BackupModule as any).resolveInitialCompletedVnDate;
      expect(typeof resolveInitialFn).toBe('function');
      const cfg = resolveR2BackupConfig(validEnv);

      // 03:05 ICT on 2026-12-10 = 2026-12-09T20:05:00.000Z
      const rebootAt0305Vn = () => new Date('2026-12-09T20:05:00.000Z');

      // Case 1: Only yesterday's backup exists in R2 -> must NOT mark 2026-12-10 completed (returns null)
      const whenMissingToday = await resolveInitialFn(
        cfg,
        {},
        {
          now: rebootAt0305Vn,
          log: () => {},
          s3Send: async () => ({
            Contents: [
              {
                Key: 'backups/mongodb/ielts-lms-2026-12-08T20-00-00-000Z.archive.gz',
                Size: 1200,
                LastModified: new Date('2026-12-08T20:00:00.000Z'),
              },
            ],
          }),
        },
      );
      expect(whenMissingToday).toBeNull();

      // Case 2: Today's 03:00 ICT backup (2026-12-09T20:00:02Z) already exists in R2 -> marks '2026-12-10' completed
      const whenAlreadyBackedUp = await resolveInitialFn(
        cfg,
        {},
        {
          now: rebootAt0305Vn,
          log: () => {},
          s3Send: async () => ({
            Contents: [
              {
                Key: 'backups/mongodb/ielts-lms-2026-12-09T20-00-02-000Z.archive.gz',
                Size: 1500,
                LastModified: new Date('2026-12-09T20:00:02.000Z'),
              },
            ],
          }),
        },
      );
      expect(whenAlreadyBackedUp).toBe('2026-12-10');

      // Case 3: Transient network error listing R2 -> graceful fallback without throwing (returns null)
      const whenTransientError = await resolveInitialFn(
        cfg,
        {},
        {
          now: rebootAt0305Vn,
          log: () => {},
          s3Send: async () => {
            throw new Error('ECONNRESET transient R2 error');
          },
        },
      );
      expect(whenTransientError).toBeNull();
    });
  });
});
