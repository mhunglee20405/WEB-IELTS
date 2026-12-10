# VPS Production Deployment (`VN-4` + Cloudflare R2 + GitHub Actions) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Railway + MongoDB Atlas deployment setup with a self-contained production stack for a `VN-4` Vietnam VPS (2 vCPU, 4GB RAM, 30GB SSD, Ubuntu 24.04 LTS) backed by Cloudflare DNS/WAF/R2, Resend SMTP, automated R2 MongoDB backups, and zero-build GitHub Actions GHCR -> SSH deployment.

**Architecture:** `docker-compose.prod.yml` orchestrates `caddy` (sole public reverse proxy on `80/443`), `frontend` (Next.js 16 standalone), `backend-api` (`APP_ROLE=api`), `backend-worker` (`APP_ROLE=worker`), `db-backup` (`APP_ROLE=backup` running `r2-backup.js` daily at `03:00 Asia/Ho_Chi_Minh`), `mongodb` (`mongo:7.0` 1-node Replica Set `rs0` with keyFile auth and `0.75GB` WiredTiger cache cap) + `mongo-init`, and `redis` (`redis:7.4-alpine` with AOF + `256mb` cap). GitHub Actions builds both Backend and Frontend images into `ghcr.io` after `CI Quality Gate` passes on `main`, then deploys over SSH via `docker compose pull && up -d` so the 4GB/30GB VPS never runs `docker build`.

**Tech Stack:** Docker Compose v2, Caddy 2 Alpine, MongoDB 7.0 Replica Set, Redis 7.4 Alpine, Node.js 22 Alpine (`mongodb-tools` + `@aws-sdk/client-s3`), GitHub Actions + GHCR, Jest.

**Spec:** `docs/superpowers/specs/2026-12-09-vps-production-deployment-design.md`

## Global Constraints

- Target VPS profile: `VN-4` (`2 vCPU`, `4 GB RAM`, `30 GB SSD`, Ubuntu 24.04 LTS, Vietnam DC).
- `STORAGE_TYPE=s3` pointing to Cloudflare R2 is mandatory in production; media files must never accumulate on the 30GB VPS SSD.
- Only `caddy` may bind public host ports (`80` and `443`); `mongodb` (`27017`), `redis` (`6379`), `backend-api`, `backend-worker`, `frontend`, and `db-backup` must stay strictly on the internal Docker network.
- Every long-running service in `docker-compose.prod.yml` must configure `json-file` log rotation (`max-size: "10m"`, `max-file: "3"`).
- `mongodb` must cap WiredTiger cache with `--wiredTigerCacheSizeGB 0.75` and enforce authentication + `--replSet rs0`.
- `Backend/railway.json` and `frontend/railway.json` must be deleted, and `.railway.internal` must be removed from CI/CD and deployment docs.
- Never run `docker build` on the production VPS; images are built exclusively in GitHub Actions and pulled from `ghcr.io`.
- Git commits remain deferred until explicit user confirmation.

## Review Focus

1. **Malformed R2 endpoint or missing S3 credentials:** `resolveR2BackupConfig(env)` rejects missing `S3_ENDPOINT` / `S3_BUCKET` / `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` and rejects `S3_ENDPOINT` containing a bucket path segment (e.g. `https://<acct>.r2.cloudflarestorage.com/my-bucket`), stripping only trailing `/`.
2. **Temporary `.archive.gz` leak on the 30GB SSD when `mongodump`, R2 upload, or `mongorestore` fails:** `runBackupOnce` and `restoreBackupFromR2` always unlink their temporary `/tmp/ielts-mongodb-*.archive.gz` file in `finally`, even on command or network failure.
3. **03:00 `Asia/Ho_Chi_Minh` daily backup schedule drift or duplicate uploads:** `shouldTriggerDailyVnBackup(now, targetHm, lastCompletedVnDate)` fires whenever `Asia/Ho_Chi_Minh` local time is `>= targetHm` (`"03:00"`) and `lastCompletedVnDate !== currentVnDate`, and never fires twice on the same VN calendar date.
4. **Accidental destructive overwrite during R2 restore:** `restoreBackupFromR2` throws immediately unless `confirmRestore === true` (`--confirm-restore`) and `key` begins with the configured backup prefix (`backups/mongodb/`).
5. **Accidental public DB/Redis port exposure, missing log rotation, or invalid Compose syntax:** `vps-deployment.spec.ts` parses `docker-compose.prod.yml`, `.env.production.example`, `docker/Caddyfile`, `.github/workflows/ci.yml`, and `.github/workflows/deploy.yml` (and runs `docker compose config`) to enforce zero non-Caddy host port bindings, log rotation on all services, WiredTiger cache cap, and complete removal of Railway artifacts.

---

### Task 1: Cloudflare R2 MongoDB Backup/Restore CLI & `Backend/Dockerfile` `backup` Role

**Files:**
- Create: `Backend/src/database/scripts/r2-backup.ts`
- Create: `Backend/src/database/scripts/r2-backup.spec.ts`
- Modify: `Backend/Dockerfile`
- Modify: `Backend/package.json`

**Interfaces:**
- Consumes: `@aws-sdk/client-s3` (`S3Client`, `PutObjectCommand`, `GetObjectCommand`, `ListObjectsV2Command`), system binaries `mongodump` and `mongorestore` (`mongodb-tools` in Alpine).
- Produces:
  - `resolveR2BackupConfig(env: NodeJS.ProcessEnv): R2BackupConfig`
  - `shouldTriggerDailyVnBackup(now: Date, targetHm: string, lastCompletedVnDate: string | null): { shouldRun: boolean; vnDate: string }`
  - `runBackupOnce(config: R2BackupConfig, deps?: BackupRuntimeDeps): Promise<{ key: string; sizeBytes: number }>`
  - `listBackupsFromR2(config: R2BackupConfig, deps?: BackupRuntimeDeps): Promise<Array<{ key: string; sizeBytes: number; lastModified?: string }>>`
  - `restoreBackupFromR2(options: { key: string; confirmRestore: boolean }, config: R2BackupConfig, deps?: BackupRuntimeDeps): Promise<void>`
  - Compiled entrypoint `dist/database/scripts/r2-backup.js` supporting CLI commands: `backup`, `daemon`, `list`, `restore --key=<key> --confirm-restore`.

- [ ] **Step 1: Write failing unit tests in `Backend/src/database/scripts/r2-backup.spec.ts`**
  Cover all 4 R2 backup Review Focus cases:
  - `resolveR2BackupConfig` validates required env vars (`MONGODB_URI`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), strips trailing `/`, and throws when `S3_ENDPOINT` includes a non-empty URL pathname.
  - `shouldTriggerDailyVnBackup` converts UTC timestamps to `Asia/Ho_Chi_Minh` (`UTC+7`), returns `shouldRun: false` at `02:59+07:00`, `shouldRun: true` at `03:00+07:00` when `lastCompletedVnDate` differs, and `shouldRun: false` once `lastCompletedVnDate === vnDate`.
  - `runBackupOnce` invokes `mongodump --uri=... --archive=<tmpFile> --gzip`, uploads to `backups/mongodb/ielts-lms-<timestamp>.archive.gz` via `PutObjectCommand`, and deletes `<tmpFile>` both on success and when `s3.send` rejects.
  - `restoreBackupFromR2` rejects without `confirmRestore: true` or when `key` is outside `backups/mongodb/`, downloads object stream to `<tmpFile>`, runs `mongorestore --uri=... --archive=<tmpFile> --gzip --drop`, and always deletes `<tmpFile>` in `finally`.

- [ ] **Step 2: Run Jest on `r2-backup.spec.ts` to verify RED**
  Run: `cd Backend && npx jest src/database/scripts/r2-backup.spec.ts`
  Expected: FAIL (`Cannot find module './r2-backup'`).

- [ ] **Step 3: Implement `Backend/src/database/scripts/r2-backup.ts`, update `Backend/Dockerfile` and `Backend/package.json`**
  - Implement exported pure/DI functions + CLI runner (`backup`, `daemon` polling every 60s with clean `SIGTERM`/`SIGINT` shutdown, `list`, `restore`) in `Backend/src/database/scripts/r2-backup.ts`.
  - Update `Backend/Dockerfile` runner stage: `RUN apk add --no-cache tini mongodb-tools` and add `elif [ "$APP_ROLE" = "backup" ]; then pgrep -f "[n]ode.*r2-backup" >/dev/null || exit 1;` to `HEALTHCHECK`.
  - Add `"db:r2-backup": "ts-node -r tsconfig-paths/register src/database/scripts/r2-backup.ts"` to `Backend/package.json` and ensure `npm run build` emits `dist/database/scripts/r2-backup.js`.

- [ ] **Step 4: Run Jest & Backend build to verify GREEN**
  Run: `cd Backend && npx jest src/database/scripts/r2-backup.spec.ts && npm run build`
  Expected: PASS (`0` failures) and `Backend/dist/database/scripts/r2-backup.js` exists.

---

### Task 2: Production Docker Compose Stack, Caddy Reverse Proxy, VPS Bootstrap Script & Railway Cleanup

**Files:**
- Create: `docker-compose.prod.yml`
- Create: `.env.production.example`
- Create: `docker/Caddyfile`
- Create: `docker/scripts/bootstrap-vps.sh`
- Modify: `Backend/.env.production.example`
- Delete: `Backend/railway.json`
- Delete: `frontend/railway.json`
- Create: `Backend/src/config/vps-deployment.spec.ts`

**Interfaces:**
- Consumes: `dist/database/scripts/r2-backup.js` and `APP_ROLE=backup` healthcheck from Task 1.
- Produces:
  - `docker-compose.prod.yml` defining services: `caddy`, `mongodb`, `mongo-init`, `redis`, `backend-api`, `backend-worker`, `frontend`, `db-backup` on private bridge network `ielts-prod-net`.
  - `.env.production.example` with all required production variables (`GHCR_OWNER`, `IMAGE_TAG`, `APP_DOMAIN`, `ACME_EMAIL`, `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD`, `MONGO_REPLICA_SET_KEY`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `S3_*`, `SMTP_*`, `BACKUP_DAILY_TIME_VN`).
  - `docker/Caddyfile` routing `/api/v1/*` -> `backend-api:3000` (with `request_body { max_size 60MB }`) and `*` -> `frontend:3000`, plus `www.{$APP_DOMAIN}` canonical redirect and security/compression settings.
  - `docker/scripts/bootstrap-vps.sh` automating Ubuntu 24.04 setup (`2G` `/swapfile`, `vm.swappiness=10`, UFW `OpenSSH`/`80`/`443`, official Docker Engine + Compose plugin, `/opt/web-ielts` layout).

- [ ] **Step 1: Write failing infrastructure verification tests in `Backend/src/config/vps-deployment.spec.ts`**
  Assert:
  - `Backend/railway.json` and `frontend/railway.json` do not exist.
  - `docker-compose.prod.yml` defines `caddy`, `mongodb`, `mongo-init`, `redis`, `backend-api`, `backend-worker`, `frontend`, `db-backup`.
  - Only `caddy` declares `ports` (`80:80`, `443:443`); no other service exposes host ports.
  - Every long-running service specifies `json-file` logging with `max-size: "10m"` and `max-file: "3"`.
  - `mongodb` configures `--replSet rs0`, `--keyFile`, and `--wiredTigerCacheSizeGB 0.75`.
  - `redis` configures `--appendonly yes`, `--maxmemory 256mb`, and `--requirepass`.
  - `docker/Caddyfile` proxies `/api/v1/*` to `backend-api:3000` and fallback traffic to `frontend:3000`.

- [ ] **Step 2: Run Jest on `vps-deployment.spec.ts` to verify RED**
  Run: `cd Backend && npx jest src/config/vps-deployment.spec.ts`
  Expected: FAIL (`docker-compose.prod.yml` missing / `railway.json` still present).

- [ ] **Step 3: Create `docker-compose.prod.yml`, `.env.production.example`, `docker/Caddyfile`, `docker/scripts/bootstrap-vps.sh`, update `Backend/.env.production.example`, and delete `Backend/railway.json` & `frontend/railway.json`**
  - In `mongodb`, write `MONGO_REPLICA_SET_KEY` into `/tmp/mongo-keyfile` (`chmod 400`, `chown mongodb:mongodb`) before `exec docker-entrypoint.sh mongod --replSet rs0 --keyFile /tmp/mongo-keyfile --wiredTigerCacheSizeGB 0.75 --bind_ip_all`.
  - In `mongo-init`, idempotently initiate `rs0` (`host: 'mongodb:27017'`) and upsert `MONGO_APP_USER` (`readWrite` on `ielts_lms_prod`) so `backend-api`, `backend-worker`, and `db-backup` connect with least-privilege credentials (`authSource=ielts_lms_prod`).

- [ ] **Step 4: Run Jest & `docker compose config` validation to verify GREEN**
  Run: `cd Backend && npx jest src/config/vps-deployment.spec.ts && cd .. && docker compose -f docker-compose.prod.yml --env-file .env.production.example config --quiet`
  Expected: PASS (`0` failures and exit code `0` from `docker compose config --quiet`).

---

### Task 3: Zero-Build GitHub Actions CI/CD Workflow (`.github/workflows/deploy.yml`) & `DEPLOY.md` Runbook

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `.github/workflows/deploy.yml`
- Modify: `DEPLOY.md`
- Modify: `README.md`
- Modify: `Backend/src/config/vps-deployment.spec.ts`

**Interfaces:**
- Consumes: `docker-compose.prod.yml`, `docker/Caddyfile`, `docker/scripts/bootstrap-vps.sh`, and `.env.production.example` from Task 2.
- Produces:
  - `.github/workflows/deploy.yml` triggered on `workflow_run` (`workflows: ["CI Quality Gate"]`, `types: [completed]`, `branches: [main]`) and `workflow_dispatch`, pushing `ghcr.io/<owner>/web-ielts-backend` and `ghcr.io/<owner>/web-ielts-frontend` (`:latest` and `:<sha>`) and deploying via SSH to `/opt/web-ielts` on the VPS with post-deploy `/api/v1/health/ready` verification.
  - Complete Vietnamese production handbook in `DEPLOY.md` tailored to `VN-4` VPS + Cloudflare DNS/WAF/R2 + Resend + GitHub Actions + R2 backup/restore.

- [ ] **Step 1: Extend `Backend/src/config/vps-deployment.spec.ts` with CI/CD & documentation assertions (RED)**
  Assert:
  - Neither `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, nor `DEPLOY.md` contains `.railway.internal`, `railway.com`, or `RENDER_DEPLOY_HOOK_URL`.
  - `.github/workflows/deploy.yml` builds and pushes both `web-ielts-backend` and `web-ielts-frontend` to `ghcr.io`, syncs `docker-compose.prod.yml` + `docker/Caddyfile`, runs `docker compose -f docker-compose.prod.yml pull` and `up -d`, and checks `/api/v1/health/ready`.

- [ ] **Step 2: Run Jest on `vps-deployment.spec.ts` to verify RED**
  Run: `cd Backend && npx jest src/config/vps-deployment.spec.ts`
  Expected: FAIL (`ci.yml` still contains `backend-api.railway.internal`, `deploy.yml` still contains `RENDER_DEPLOY_HOOK_URL`, `DEPLOY.md` still references Railway).

- [ ] **Step 3: Update `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `DEPLOY.md`, and `README.md`**
  - Update `.github/workflows/ci.yml` line 162 `BACKEND_INTERNAL_URL` to `http://backend-api:3000`.
  - Rewrite `.github/workflows/deploy.yml` to build `backend` and `frontend` in parallel matrix/jobs after `CI Quality Gate` succeeds on `main` (or via `workflow_dispatch`), upload `docker-compose.prod.yml` and `docker/Caddyfile` to `${VPS_APP_DIR:-/opt/web-ielts}`, log into `ghcr.io` on the VPS if configured, pull `IMAGE_TAG=${GITHUB_SHA}`, run `docker compose -f docker-compose.prod.yml --env-file .env.production up -d --remove-orphans`, prune dangling images, and verify `http://127.0.0.1/api/v1/health/ready` (or backend container readiness).
  - Rewrite `DEPLOY.md` end-to-end for `VN-4` Ubuntu 24.04 + Cloudflare + R2 (media + 14-day backup lifecycle rule) + Resend + GitHub Secrets + one-time `init:indexes` & `bootstrap:admin` + SSH Tunnel for MongoDB Compass + 1-command disaster recovery from R2; update section 1 & 5 of `README.md`.

- [ ] **Step 4: Run full verification suite (Jest, Vitest, Typecheck, Lint, `docker compose config`) to verify GREEN**
  Run:
  - `docker compose -f docker-compose.prod.yml --env-file .env.production.example config --quiet`
  - `cd Backend && npx tsc --noEmit && npm test`
  - `cd frontend && npm run typecheck && npm test`
  Expected: All commands exit `0` with `0` test failures.
