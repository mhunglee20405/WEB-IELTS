import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

describe('VPS Production Deployment Infrastructure (Task 2)', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const composeProdPath = path.join(repoRoot, 'docker-compose.prod.yml');
  const envProdExamplePath = path.join(repoRoot, '.env.production.example');
  const caddyfilePath = path.join(repoRoot, 'docker', 'Caddyfile');
  const bootstrapScriptPath = path.join(repoRoot, 'docker', 'scripts', 'bootstrap-vps.sh');

  it('removes legacy Railway configuration files', () => {
    expect(fs.existsSync(path.join(repoRoot, 'Backend', 'railway.json'))).toBe(false);
    expect(fs.existsSync(path.join(repoRoot, 'frontend', 'railway.json'))).toBe(false);
  });

  it('provides docker-compose.prod.yml, .env.production.example, Caddyfile, and bootstrap-vps.sh', () => {
    expect(fs.existsSync(composeProdPath)).toBe(true);
    expect(fs.existsSync(envProdExamplePath)).toBe(true);
    expect(fs.existsSync(caddyfilePath)).toBe(true);
    expect(fs.existsSync(bootstrapScriptPath)).toBe(true);
  });

  it('validates docker-compose.prod.yml via docker compose config with strict security & VN-4 30GB disk guards', () => {
    const rawJson = execFileSync(
      'docker',
      [
        'compose',
        '-f',
        composeProdPath,
        '--env-file',
        envProdExamplePath,
        'config',
        '--format',
        'json',
      ],
      { cwd: repoRoot, encoding: 'utf-8' },
    );
    const parsed = JSON.parse(rawJson);
    const services = parsed.services || {};

    const expectedServices = [
      'caddy',
      'mongodb',
      'mongo-init',
      'redis',
      'backend-api',
      'backend-worker',
      'frontend',
      'db-backup',
    ];
    for (const svc of expectedServices) {
      expect(services[svc]).toBeDefined();
    }

    // Only caddy may bind host ports (80 & 443)
    const caddyPorts = (services.caddy.ports || []).map((p: any) => Number(p.published));
    expect(caddyPorts).toEqual(expect.arrayContaining([80, 443]));

    const internalOnlyServices = [
      'mongodb',
      'mongo-init',
      'redis',
      'backend-api',
      'backend-worker',
      'frontend',
      'db-backup',
    ];
    for (const svc of internalOnlyServices) {
      expect(services[svc].ports || []).toHaveLength(0);
    }

    // All long-running services must cap Docker json-file logs to 10m x 3 to protect 30GB SSD
    const longRunningServices = [
      'caddy',
      'mongodb',
      'redis',
      'backend-api',
      'backend-worker',
      'frontend',
      'db-backup',
    ];
    for (const svc of longRunningServices) {
      expect(services[svc].logging?.driver).toBe('json-file');
      expect(services[svc].logging?.options?.['max-size']).toBe('10m');
      expect(services[svc].logging?.options?.['max-file']).toBe('3');
    }

    // MongoDB Replica Set rs0 + keyFile auth + 0.75GB WiredTiger cache cap for 4GB RAM VPS
    const mongoEntrypointAndCmd = JSON.stringify([
      services.mongodb.entrypoint,
      services.mongodb.command,
    ]);
    expect(mongoEntrypointAndCmd).toContain('--replSet');
    expect(mongoEntrypointAndCmd).toContain('rs0');
    expect(mongoEntrypointAndCmd).toContain('--keyFile');
    expect(mongoEntrypointAndCmd).toContain('--wiredTigerCacheSizeGB');
    expect(mongoEntrypointAndCmd).toContain('0.75');

    // Redis persistence + 256mb cap + password authentication
    const redisCmd = JSON.stringify(services.redis.command);
    expect(redisCmd).toContain('--appendonly');
    expect(redisCmd).toContain('--maxmemory');
    expect(redisCmd).toContain('256mb');
    expect(redisCmd).toContain('--requirepass');

    // Production storage must enforce Cloudflare R2 (STORAGE_TYPE=s3), never local disk
    expect(services['backend-api'].environment?.STORAGE_TYPE).toBe('s3');
    expect(services['backend-worker'].environment?.STORAGE_TYPE).toBe('s3');
    expect(services['db-backup'].environment?.APP_ROLE).toBe('backup');
  });

  it('configures Caddyfile with Cloudflare trusted_proxies and routes /api/v1/* to backend-api:3000', () => {
    const caddyContent = fs.readFileSync(caddyfilePath, 'utf-8');
    expect(caddyContent).toContain('trusted_proxies static');
    expect(caddyContent).toContain('173.245.48.0/20');
    expect(caddyContent).toContain('2400:cb00::/32');
    expect(caddyContent).toContain('backend-api:3000');
    expect(caddyContent).toContain('frontend:3000');
    expect(caddyContent).toContain('/api/v1/*');
    expect(caddyContent).toContain('max_size 60MB');
  });

  it('eliminates Railway/Render references and hardens SSH deploy, image pruning, Caddy reload, and restore runbook', () => {
    const ciContent = fs.readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf-8');
    const deployWfContent = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'deploy.yml'),
      'utf-8',
    );
    const deployDocContent = fs.readFileSync(path.join(repoRoot, 'DEPLOY.md'), 'utf-8');
    const bootstrapContent = fs.readFileSync(bootstrapScriptPath, 'utf-8');

    for (const content of [ciContent, deployWfContent, deployDocContent]) {
      expect(content).not.toContain('.railway.internal');
      expect(content).not.toContain('railway.com');
      expect(content).not.toContain('RENDER_DEPLOY_HOOK_URL');
    }

    expect(ciContent).toContain('BACKEND_INTERNAL_URL: http://backend-api:3000');
    expect(deployWfContent).toContain('web-ielts-backend');
    expect(deployWfContent).toContain('web-ielts-frontend');
    expect(deployWfContent).toContain('docker-compose.prod.yml');
    expect(deployWfContent).toContain('/api/v1/health/ready');

    // Critical SSH, CRLF stripping, tagged image prune (-af), and live Caddy reload guards
    expect(deployWfContent).not.toContain('"-i ~/.ssh/');
    expect(deployWfContent).toContain('$HOME/.ssh/vps_deploy_key');
    expect(deployWfContent).toContain("tr -d '\\r'");
    expect(deployWfContent).toMatch(/docker image prune -af --filter "until=\d+h"/);
    expect(deployWfContent).toContain('caddy reload --config /etc/caddy/Caddyfile');

    // Bootstrap SSH_PORT & DEPLOY_USER parameterization + safe stop-writers restore workflow in DEPLOY.md
    expect(bootstrapContent).toContain('SSH_PORT="${SSH_PORT:-22}"');
    expect(bootstrapContent).toContain('DEPLOY_USER');
    expect(deployDocContent).toContain('stop backend-api backend-worker');
    expect(deployDocContent).not.toContain('#  # IV.');
    expect(deployDocContent).toContain('## IV.');
    expect(deployDocContent).not.toContain('ở mục `2.3`');
    expect(deployDocContent).toContain('127.0.0.1:27019');
    expect(deployDocContent).toContain('NODE_OPTIONS="--max-old-space-size=256"');
  });

  it('hardens frontend & Backend Dockerfiles (copy scripts before npm ci, IPv4 0.0.0.0 bind, backend-api internal URL, no stale PaaS comments)', () => {
    const frontendDockerfile = fs.readFileSync(
      path.join(repoRoot, 'frontend', 'Dockerfile'),
      'utf-8',
    );
    const backendDockerfile = fs.readFileSync(
      path.join(repoRoot, 'Backend', 'Dockerfile'),
      'utf-8',
    );

    const copyScriptsIdx = frontendDockerfile.indexOf('COPY scripts ./scripts');
    const npmCiIdx = frontendDockerfile.indexOf('RUN npm ci');
    expect(copyScriptsIdx).toBeGreaterThan(-1);
    expect(npmCiIdx).toBeGreaterThan(copyScriptsIdx);

    expect(frontendDockerfile).toContain('ARG BACKEND_INTERNAL_URL=http://backend-api:3000');
    expect(frontendDockerfile).not.toContain('HOSTNAME=::');
    expect(frontendDockerfile).toContain('HOSTNAME=${HOSTNAME:-0.0.0.0}');
    expect(frontendDockerfile).not.toMatch(/Railway/i);
    expect(backendDockerfile).not.toMatch(/Render 512MB/i);
  });

  it('enforces Git secret/artifact hygiene (.gitignore) and LF line endings (.gitattributes & deployment files)', () => {
    const gitignoreContent = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf-8');
    expect(gitignoreContent).toContain('*credentials*.txt');
    expect(gitignoreContent).toContain('*secret*.txt');
    expect(gitignoreContent).toContain('*.zip');
    expect(gitignoreContent).toContain('RISE IELTS Brand Identity.pdf');

    const gitattributesPath = path.join(repoRoot, '.gitattributes');
    expect(fs.existsSync(gitattributesPath)).toBe(true);
    const gitattributesContent = fs.readFileSync(gitattributesPath, 'utf-8');
    expect(gitattributesContent).toContain('* text=auto eol=lf');
    expect(gitattributesContent).toContain('*.sh');
    expect(gitattributesContent).toContain('Dockerfile*');
    expect(gitattributesContent).toContain('Caddyfile');

    const lfProtectedFiles = [
      path.join(repoRoot, 'docker', 'scripts', 'bootstrap-vps.sh'),
      path.join(repoRoot, 'docker', 'Caddyfile'),
      composeProdPath,
      path.join(repoRoot, 'Backend', 'Dockerfile'),
      path.join(repoRoot, 'frontend', 'Dockerfile'),
      path.join(repoRoot, '.github', 'workflows', 'ci.yml'),
      path.join(repoRoot, '.github', 'workflows', 'deploy.yml'),
    ];
    for (const filePath of lfProtectedFiles) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      expect(raw.includes('\r\n')).toBe(false);
    }
  });

  it('hardens Compose healthchecks, stop_grace_period, mongo-init primary guard, Caddy HSTS, bootstrap fail2ban, and CI/CD rollback', () => {
    const rawJson = execFileSync(
      'docker',
      [
        'compose',
        '-f',
        composeProdPath,
        '--env-file',
        envProdExamplePath,
        'config',
        '--format',
        'json',
      ],
      { cwd: repoRoot, encoding: 'utf-8' },
    );
    const parsed = JSON.parse(rawJson);
    const services = parsed.services || {};

    // db-backup 300s stop_grace_period
    expect(['300s', '5m0s']).toContain(services['db-backup'].stop_grace_period);

    // caddy healthcheck on 127.0.0.1:2019
    expect(services.caddy.healthcheck).toBeDefined();
    expect(JSON.stringify(services.caddy.healthcheck.test)).toContain('127.0.0.1:2019');

    // redis healthcheck via REDISCLI_AUTH without password on CLI argv
    expect(services.redis.environment?.REDISCLI_AUTH).toBeDefined();
    const redisHcTest = JSON.stringify(services.redis.healthcheck?.test || []);
    expect(redisHcTest).toContain('grep -q PONG');
    expect(redisHcTest).not.toContain('-a');

    // frontend runtime environment & fast startup healthcheck overrides
    expect(services.frontend.environment?.HOSTNAME).toBe('0.0.0.0');
    expect(services.frontend.environment?.NEXT_PUBLIC_API_MODE).toBeUndefined();
    expect(services.frontend.environment?.NEXT_PUBLIC_API_BASE_URL).toBeUndefined();
    expect(services.frontend.environment?.NEXT_PUBLIC_DEFAULT_TIMEZONE).toBeUndefined();
    expect(services['backend-api'].healthcheck).toBeDefined();
    expect(services.frontend.healthcheck).toBeDefined();

    // mongo-init verifies rs0 PRIMARY before createUser
    const mongoInitCmd = JSON.stringify(services['mongo-init'].command);
    expect(mongoInitCmd).toContain('Timed out waiting for MongoDB rs0 PRIMARY');

    // Caddyfile HSTS & Server header removal on both www and apex blocks
    const caddyContent = fs.readFileSync(caddyfilePath, 'utf-8');
    const hstsMatches = caddyContent.match(/Strict-Transport-Security\s+"max-age=63072000;\s*includeSubDomains;\s*preload"/g);
    const minusServerMatches = caddyContent.match(/header\s+-Server|-Server/g);
    expect((hstsMatches || []).length).toBeGreaterThanOrEqual(2);
    expect((minusServerMatches || []).length).toBeGreaterThanOrEqual(2);

    // bootstrap-vps.sh noninteractive dpkg confold, fail2ban sshd.local with SSH_PORT, and missing DEPLOY_USER warning
    const bootstrapContent = fs.readFileSync(bootstrapScriptPath, 'utf-8');
    expect(bootstrapContent).toContain('--force-confdef');
    expect(bootstrapContent).toContain('--force-confold');
    expect(bootstrapContent).toContain('/etc/fail2ban/jail.d/sshd.local');
    expect(bootstrapContent).toContain('port = ${SSH_PORT}');
    expect(bootstrapContent).toMatch(/WARNING.*DEPLOY_USER/i);

    // ci.yml docker-build-check job for both Backend & frontend
    const ciContent = fs.readFileSync(path.join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf-8');
    expect(ciContent).toContain('docker-build-check:');
    expect(ciContent).toContain('docker/setup-buildx-action@v3');
    expect(ciContent).toContain('docker/build-push-action@v5');
    expect(ciContent).toContain('./Backend/Dockerfile');
    expect(ciContent).toContain('./frontend/Dockerfile');

    // deploy.yml main-branch guard, GHCR_OWNER login + ephemeral logout, PREV_TAG rollback, frontend /login check, prune AFTER readiness
    const deployWfContent = fs.readFileSync(
      path.join(repoRoot, '.github', 'workflows', 'deploy.yml'),
      'utf-8',
    );
    expect(deployWfContent).toContain("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'");
    expect(deployWfContent).toContain('docker logout ghcr.io');
    expect(deployWfContent).toContain('PREV_TAG');
    expect(deployWfContent).toContain('trap cleanup EXIT');
    expect(deployWfContent).toContain('rm -f -- docker-compose.next.yml docker/Caddyfile.next');
    expect(deployWfContent).toContain('stop caddy frontend backend-api backend-worker db-backup');
    expect(deployWfContent).toContain('rmdir -- "$PREVIOUS_DIR"');
    expect(deployWfContent).toContain('http://127.0.0.1:3000/login');

    const readyCheckIdx = deployWfContent.indexOf('/api/v1/health/ready');
    const loginCheckIdx = deployWfContent.indexOf('http://127.0.0.1:3000/login');
    expect(deployWfContent).toContain('environment: production');
    expect(deployWfContent).toContain('cp "$PREVIOUS_DIR/Caddyfile" docker/Caddyfile');
    expect(deployWfContent).toContain('cp "$PREVIOUS_DIR/docker-compose.prod.yml" docker-compose.prod.yml');
    const trap = deployWfContent.indexOf("trap 'rollback_on_failure' ERR");
    expect(trap).toBeGreaterThan(-1);
    expect(deployWfContent.indexOf('cp docker/Caddyfile.next docker/Caddyfile')).toBeGreaterThan(trap);
    expect(deployWfContent.indexOf('/api/v1/health/worker')).toBeGreaterThan(trap);
    expect(deployWfContent.lastIndexOf('caddy reload')).toBeGreaterThan(trap);
    expect(deployWfContent.lastIndexOf('trap - ERR')).toBeGreaterThan(deployWfContent.lastIndexOf('caddy reload'));
    const pruneIdx = deployWfContent.indexOf('docker image prune -af');
    expect(readyCheckIdx).toBeGreaterThan(-1);
    expect(loginCheckIdx).toBeGreaterThan(-1);
    expect(pruneIdx).toBeGreaterThan(readyCheckIdx);
    expect(pruneIdx).toBeGreaterThan(loginCheckIdx);
  });
});
