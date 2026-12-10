import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  Optional,
  Inject,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as argon2 from 'argon2';
import { v4 as uuidv4 } from 'uuid';
import Redis from 'ioredis';
import { buildRedisConnectionOptions } from 'src/config/redis.util';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { UserStatus } from 'src/database/schemas/enums';
import { LoginDto } from './dto/login.dto';
import { ChangeEmailDto } from './dto/change-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';

/**
 * OWASP-compliant bounded Argon2id configuration (~19MB RAM instead of 64MB)
 * to prevent V8/native OOM spikes on constrained 512MB cloud containers.
 */
export const PASSWORD_ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

const FALLBACK_STORE_EVICT_THRESHOLD = 500;
const FALLBACK_STORE_MAX_ENTRIES = 5000;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

interface StoredRefreshToken {
  userId: string;
  tokenHash: string;
  family: string;
}

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthService.name);
  private redisClient: Redis | null = null;
  private isRedisConnected = false;
  private readonly redisKeyPrefix: string;

  // In-memory fallback store for unit tests or when Redis is offline
  private readonly fallbackStore = new Map<string, { payload: string; expiresAt: number }>();

  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    private jwtService: JwtService,
    private configService: ConfigService,
    private auditService: AuditService,
    @Optional() @Inject('AUTH_REDIS_CLIENT') private injectedRedis?: Redis,
    @Optional() private readonly mailService?: MailService,
  ) {
    this.redisKeyPrefix =
      this.configService.get<string>('redis.keyPrefix', 'ielts:customer:') ?? 'ielts:customer:';
  }

  private attachRedisLifecycleListeners(client: Redis): void {
    if (typeof client?.on !== 'function') {
      return;
    }
    client.on('ready', () => {
      this.isRedisConnected = true;
    });
    client.on('error', () => {
      this.isRedisConnected = false;
    });
    client.on('close', () => {
      this.isRedisConnected = false;
    });
    client.on('end', () => {
      this.isRedisConnected = false;
    });
  }

  async onModuleInit() {
    if (this.injectedRedis) {
      this.redisClient = this.injectedRedis;
      this.isRedisConnected = true;
      this.attachRedisLifecycleListeners(this.injectedRedis);
      return;
    }

    const isTestEnv =
      (this.configService.get<string>('nodeEnv') || process.env.NODE_ENV) === 'test';

    try {
      const client = new Redis({
        ...buildRedisConnectionOptions(this.configService),
        keyPrefix: this.redisKeyPrefix,
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: isTestEnv ? () => null : (times: number) => Math.min(times * 500, 5000),
      });

      this.redisClient = client;
      this.attachRedisLifecycleListeners(client);

      await client.connect();
      this.isRedisConnected = true;
      this.logger.log('AuthService: Redis connected for refresh token store');
    } catch (err: any) {
      this.isRedisConnected = false;
      if (isTestEnv && this.redisClient) {
        try {
          this.redisClient.disconnect();
        } catch {
          // ignore test-mode disconnect error
        }
      }
      this.logger.warn(
        `AuthService: Redis unavailable (${err?.message || err}). Falling back to memory store (auto-reconnect active).`,
      );
    }
  }

  async onModuleDestroy() {
    if (this.redisClient && !this.injectedRedis) {
      try {
        if (this.isRedisConnected) {
          await this.redisClient.quit();
        } else {
          this.redisClient.disconnect();
        }
      } catch {
        try {
          this.redisClient.disconnect();
        } catch {
          // ignore on shutdown
        }
      } finally {
        this.redisClient = null;
        this.isRedisConnected = false;
      }
    }
  }

  async hashPassword(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, PASSWORD_ARGON2_OPTIONS);
  }

  private hashTokenSecret(rawSecret: string): string {
    const hmacKey =
      this.configService.get<string>('jwt.refreshSecret') ||
      this.configService.get<string>('jwt.accessSecret') ||
      'fallback-hmac-secret';
    const digest = crypto.createHmac('sha256', hmacKey).update(rawSecret).digest('hex');
    return `hmac:${digest}`;
  }

  private async verifyTokenSecret(storedHash: string, rawSecret: string): Promise<boolean> {
    if (!storedHash || typeof storedHash !== 'string') {
      return false;
    }

    if (storedHash.startsWith('hmac:')) {
      const expectedHex = storedHash.slice('hmac:'.length);
      const computedHex = this.hashTokenSecret(rawSecret).slice('hmac:'.length);
      if (
        expectedHex.length === 0 ||
        expectedHex.length !== computedHex.length ||
        expectedHex.length % 2 !== 0
      ) {
        return false;
      }
      try {
        return crypto.timingSafeEqual(
          Buffer.from(expectedHex, 'hex'),
          Buffer.from(computedHex, 'hex'),
        );
      } catch {
        return false;
      }
    }

    if (storedHash.startsWith('$argon2')) {
      try {
        return await argon2.verify(storedHash, rawSecret);
      } catch {
        return false;
      }
    }

    return false;
  }

  async validateUser(email: string, password: string): Promise<UserDocument> {
    const user = await this.userModel
      .findOne({ email: email.toLowerCase().trim() })
      .select('+passwordHash')
      .exec();

    // Prevent account enumeration: generic message on both missing user and invalid password
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is inactive or suspended');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return user;
  }

  async login(loginDto: LoginDto): Promise<TokenPair & { user?: any; tokens?: TokenPair }> {
    const user = await this.validateUser(loginDto.email, loginDto.password);
    const tokens = await this.generateTokenPair(user);
    const effectiveRoles =
      Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    const userSummary = {
      id: (user._id as Types.ObjectId).toHexString(),
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      roles: effectiveRoles,
      status: user.status,
      phone: user.phone,
      timezone: 'Asia/Ho_Chi_Minh',
      mustChangePassword: Boolean(user.mustChangePassword),
    };
    return {
      ...tokens,
      user: userSummary,
      tokens,
    };
  }

  private redactTokenId(tokenId: string): string {
    if (!tokenId) return '***';
    return tokenId.length > 8 ? `${tokenId.slice(0, 4)}***` : '***';
  }

  /**
   * Refreshes token pair with atomic rotation and token-family replay detection.
   * Replaying an already-rotated tokenId revokes the entire session family immediately.
   */
  async refresh(refreshToken: string): Promise<TokenPair> {
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    let tokenId = '';
    let rawSecret = '';
    if (refreshToken.includes('.')) {
      const parts = refreshToken.split('.');
      tokenId = parts[0];
      rawSecret = parts.slice(1).join('.');
    } else {
      tokenId = refreshToken;
      rawSecret = refreshToken;
    }

    const key = `auth:refresh:${tokenId}`;

    // Atomically retrieve and delete token to prevent concurrent replay race conditions
    const rawPayload = await this.atomicGetAndDel(key);
    if (!rawPayload) {
      const compromisedFamily = await this.getStoreKey(`auth:used:${tokenId}`);
      if (compromisedFamily) {
        await this.revokeTokenFamily(compromisedFamily);
        this.logger.warn(
          `Refresh token replay detected for tokenId=${this.redactTokenId(tokenId)}; revoked session family=${compromisedFamily}`,
        );
      }
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    let record: StoredRefreshToken;
    try {
      record = JSON.parse(rawPayload);
    } catch {
      throw new UnauthorizedException('Invalid refresh token record');
    }

    // Verify secret signature (HMAC-SHA256 or legacy Argon2id)
    const isMatch = await this.verifyTokenSecret(record.tokenHash, rawSecret);
    if (!isMatch) {
      if (record.family) {
        await this.revokeTokenFamily(record.family);
      }
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.userModel
      .findOne({ _id: record.userId, status: UserStatus.ACTIVE })
      .exec();

    if (!user) {
      if (record.family) {
        await this.revokeTokenFamily(record.family);
      }
      throw new UnauthorizedException('User not found or inactive');
    }

    const refreshExpiresIn = this.configService.get<string>('jwt.refreshExpiresIn', '7d');
    const ttlSeconds = Math.max(1, Math.floor(this.parseDuration(refreshExpiresIn) / 1000));
    const usedTtlSeconds = ttlSeconds;

    if (record.family) {
      await this.setStoreKey(`auth:used:${tokenId}`, record.family, usedTtlSeconds);
    }

    // Rotate: issue a new token pair in the same token family
    return this.generateTokenPair(user, record.family);
  }

  private async revokeTokenFamily(family: string): Promise<void> {
    const activeTokenId = await this.getStoreKey(`auth:family:${family}`);
    await this.deleteStoreKey(`auth:family:${family}`);
    if (activeTokenId) {
      await this.deleteStoreKey(`auth:refresh:${activeTokenId}`);
    }
  }

  /**
   * Revokes refresh token on logout after verifying token secret (idempotent).
   */
  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken || typeof refreshToken !== 'string' || !refreshToken.includes('.')) {
      return;
    }

    const parts = refreshToken.split('.');
    const tokenId = parts[0];
    const rawSecret = parts.slice(1).join('.');
    if (!tokenId || !rawSecret) {
      return;
    }

    const key = `auth:refresh:${tokenId}`;
    const rawPayload = await this.getStoreKey(key);
    if (!rawPayload) {
      return;
    }

    let parsed: Partial<StoredRefreshToken>;
    try {
      parsed = JSON.parse(rawPayload) as Partial<StoredRefreshToken>;
    } catch {
      return;
    }

    if (!parsed.tokenHash) {
      return;
    }

    const isMatch = await this.verifyTokenSecret(parsed.tokenHash, rawSecret);
    if (!isMatch) {
      this.logger.warn(
        `Rejected logout with mismatched refresh token secret for tokenId=${this.redactTokenId(tokenId)}`,
      );
      return;
    }

    await this.deleteStoreKey(key);
    if (parsed.family) {
      await this.deleteStoreKey(`auth:family:${parsed.family}`);
    }
  }

  /**
   * Revokes all active sessions/refresh tokens for a specific user.
   */
  async revokeAllUserSessions(userId: string): Promise<void> {
    // 1. In-memory store cleanup
    const revokedFamilies = new Set<string>();
    for (const [key, value] of this.fallbackStore.entries()) {
      if (!key.startsWith('auth:refresh:')) continue;
      try {
        const parsed = JSON.parse(value.payload);
        if (parsed.userId === userId) {
          this.fallbackStore.delete(key);
          if (parsed.family) {
            revokedFamilies.add(parsed.family);
          }
        }
      } catch {
        // ignore
      }
    }
    for (const family of revokedFamilies) {
      this.fallbackStore.delete(`auth:family:${family}`);
    }

    // 2. Redis store cleanup
    if (this.isRedisConnected && this.redisClient) {
      try {
        const stream = this.redisClient.scanStream({
          match: `${this.redisKeyPrefix}auth:refresh:*`,
          count: 100,
        });

        const pending: Promise<void>[] = [];
        await new Promise<void>((resolve) => {
          stream.on('data', (keys: string[]) => {
            if (!keys?.length) return;
            const work = (async () => {
              for (const rawKey of keys) {
                const key =
                  this.redisKeyPrefix && rawKey.startsWith(this.redisKeyPrefix)
                    ? rawKey.slice(this.redisKeyPrefix.length)
                    : rawKey;
                try {
                  const val = await this.redisClient?.get(key);
                  if (val) {
                    const parsed = JSON.parse(val);
                    if (parsed.userId === userId) {
                      await this.redisClient?.del(key);
                      if (parsed.family) {
                        await this.redisClient?.del(`auth:family:${parsed.family}`);
                      }
                    }
                  }
                } catch {
                  // ignore malformed payload or transient per-key failure
                }
              }
            })();
            pending.push(work);
          });
          stream.on('end', async () => {
            try {
              await Promise.all(pending);
            } finally {
              resolve();
            }
          });
          stream.on('error', async (err: any) => {
            this.logger.warn(
              `Redis scanStream error revoking sessions for user ${userId}: ${err?.message || err}`,
            );
            try {
              await Promise.allSettled(pending);
            } finally {
              resolve();
            }
          });
        });
      } catch (err: any) {
        this.logger.warn(`Could not revoke Redis sessions for user ${userId}: ${err.message}`);
      }
    }
  }

  /**
   * Secure email change for authenticated user:
   * - Requires and verifies current account password
   * - Normalizes new email and verifies uniqueness in Atlas
   * - Increments tokenVersion to invalidate stale JWTs
   * - Revokes previous refresh tokens
   * - Generates new token pair with updated email
   * - Records sanitized audit log event
   */
  async changeEmail(
    userId: string,
    dto: ChangeEmailDto,
  ): Promise<{ success: boolean; message: string; user: Record<string, unknown>; tokens: TokenPair }> {
    const user = await this.userModel.findById(userId).select('+passwordHash').exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị khóa.');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Mật khẩu hiện tại không chính xác.');
    }

    const normalizedNewEmail = dto.newEmail.toLowerCase().trim();
    if (normalizedNewEmail === user.email) {
      throw new BadRequestException('Email mới không được trùng với email hiện tại.');
    }

    const emailInUse = await this.userModel.findOne({ email: normalizedNewEmail }).exec();
    if (emailInUse) {
      throw new ConflictException('Email này đã được sử dụng bởi một tài khoản khác trong hệ thống.');
    }

    const oldEmail = user.email;
    user.email = normalizedNewEmail;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await this.revokeAllUserSessions(userId);
    const newTokens = await this.generateTokenPair(user);

    await this.auditService.log({
      action: 'USER_EMAIL_CHANGED',
      entityType: 'User',
      entityId: user._id,
      actorId: user._id,
      metadata: {
        oldEmail,
        newEmail: normalizedNewEmail,
      },
    });

    const userSummary = {
      id: (user._id as Types.ObjectId).toHexString(),
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      roles: Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role],
      status: user.status,
      phone: user.phone,
      timezone: 'Asia/Ho_Chi_Minh',
      mustChangePassword: Boolean(user.mustChangePassword),
      createdAt: (user as any).createdAt,
      updatedAt: (user as any).updatedAt,
    };

    return {
      success: true,
      message: 'Cập nhật địa chỉ email thành công.',
      user: userSummary,
      tokens: newTokens,
    };
  }

  /**
   * Secure password change for authenticated user:
   * - Requires and verifies current password
   * - Rejects password reuse
   * - Hashes new password with bounded 19MB Argon2id
   * - Clears mustChangePassword = false
   * - Increments tokenVersion & revokes all refresh tokens
   * - Records sanitized audit log event
   */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
  ): Promise<{ success: boolean; message: string; tokens: TokenPair }> {
    const user = await this.userModel.findById(userId).select('+passwordHash').exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị khóa.');
    }

    const isPasswordValid = await argon2.verify(user.passwordHash, dto.currentPassword);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Mật khẩu hiện tại không chính xác.');
    }

    const isSamePassword = await argon2.verify(user.passwordHash, dto.newPassword);
    if (isSamePassword) {
      throw new BadRequestException('Mật khẩu mới không được trùng với mật khẩu hiện tại.');
    }

    user.passwordHash = await this.hashPassword(dto.newPassword);
    user.mustChangePassword = false;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await this.revokeAllUserSessions(userId);
    const tokens = await this.generateTokenPair(user);

    await this.auditService.log({
      action: 'USER_PASSWORD_CHANGED',
      entityType: 'User',
      entityId: user._id,
      actorId: user._id,
    });

    return {
      success: true,
      message: 'Đổi mật khẩu thành công.',
      tokens,
    };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ ok: boolean; message: string }> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const user = await this.userModel
      .findOne({ email: normalizedEmail, status: UserStatus.ACTIVE })
      .exec();

    if (user) {
      const tokenId = uuidv4();
      const rawSecret = uuidv4();
      const tokenHash = this.hashTokenSecret(rawSecret);
      const resetPayload = JSON.stringify({
        userId: (user._id as Types.ObjectId).toHexString(),
        tokenHash,
      });
      // 15 minutes TTL
      await this.setStoreKey(`auth:reset:${tokenId}`, resetPayload, 15 * 60);

      const resetToken = `${tokenId}.${rawSecret}`;
      const rawFrontendUrl =
        this.configService.get<string>('frontendUrl', 'http://localhost:3000') ||
        'http://localhost:3000';
      const frontendUrl = rawFrontendUrl.replace(/\/+$/, '');
      const resetUrl = `${frontendUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;

      if (this.mailService) {
        try {
          const rendered = this.mailService.renderTemplate('password-reset', {
            fullName: user.fullName,
            resetToken,
            resetUrl,
            expiresInMinutes: 15,
          });
          // Dispatch asynchronously so SMTP latency cannot leak account existence via response timing
          void Promise.resolve(
            this.mailService.sendMail({
              to: user.email,
              ...rendered,
            }),
          ).catch((err: any) => {
            this.logger.warn(
              `Failed to send password reset email to ${user.email}: ${err?.message || err}`,
            );
          });
        } catch (err: any) {
          this.logger.warn(
            `Failed to prepare password reset email to ${user.email}: ${err?.message || err}`,
          );
        }
      }

      await this.auditService.log({
        action: 'USER_PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user._id,
        actorId: user._id,
      });
    }

    // Non-enumerating response: identical whether email exists or not
    return {
      ok: true,
      message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ ok: boolean; message: string }> {
    const rawToken = dto.token.trim();
    if (!rawToken.includes('.')) {
      throw new BadRequestException('Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
    }
    const [tokenId, ...secretParts] = rawToken.split('.');
    const rawSecret = secretParts.join('.');

    const rawPayload = await this.atomicGetAndDel(`auth:reset:${tokenId}`);
    if (!rawPayload) {
      throw new BadRequestException('Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
    }

    let parsed: { userId: string; tokenHash: string };
    try {
      parsed = JSON.parse(rawPayload);
    } catch {
      throw new BadRequestException('Mã đặt lại mật khẩu không hợp lệ.');
    }

    const valid = await this.verifyTokenSecret(parsed.tokenHash, rawSecret);
    if (!valid) {
      throw new BadRequestException('Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.');
    }

    const user = await this.userModel.findById(parsed.userId).exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị vô hiệu hóa.');
    }

    user.passwordHash = await this.hashPassword(dto.newPassword);
    user.mustChangePassword = false;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await this.revokeAllUserSessions((user._id as Types.ObjectId).toHexString());
    await this.auditService.log({
      action: 'USER_PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: user._id,
      actorId: user._id,
    });

    return {
      ok: true,
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới.',
    };
  }

  private async generateTokenPair(user: UserDocument, existingFamily?: string): Promise<TokenPair> {
    const effectiveRoles =
      Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : [user.role];
    const payload = {
      sub: (user._id as Types.ObjectId).toHexString(),
      email: user.email,
      role: user.role,
      roles: effectiveRoles,
      tv: user.tokenVersion || 0,
    };

    const accessSecret = this.configService.get<string>('jwt.accessSecret');
    const accessExpiresIn = this.configService.get<string>('jwt.accessExpiresIn', '15m');
    const refreshExpiresIn = this.configService.get<string>('jwt.refreshExpiresIn', '7d');

    const accessToken = this.jwtService.sign(payload, {
      secret: accessSecret,
      expiresIn: accessExpiresIn,
    });

    const tokenId = uuidv4();
    const rawSecret = uuidv4();
    const tokenHash = this.hashTokenSecret(rawSecret);
    const family = existingFamily || uuidv4();
    const fullRefreshToken = `${tokenId}.${rawSecret}`;

    const ttlMs = this.parseDuration(refreshExpiresIn);
    const ttlSeconds = Math.max(1, Math.floor(ttlMs / 1000));

    const storedData: StoredRefreshToken = {
      userId: (user._id as Types.ObjectId).toHexString(),
      tokenHash,
      family,
    };

    await this.setStoreKey(`auth:refresh:${tokenId}`, JSON.stringify(storedData), ttlSeconds);
    await this.setStoreKey(`auth:family:${family}`, tokenId, ttlSeconds);

    return {
      accessToken,
      refreshToken: fullRefreshToken,
      expiresIn: accessExpiresIn,
    };
  }

  private evictExpiredFallbackEntries(): void {
    const now = Date.now();
    for (const [key, entry] of this.fallbackStore.entries()) {
      if (entry.expiresAt <= now) {
        this.fallbackStore.delete(key);
      }
    }
    if (this.fallbackStore.size > FALLBACK_STORE_MAX_ENTRIES) {
      const excess = this.fallbackStore.size - FALLBACK_STORE_MAX_ENTRIES;
      let removed = 0;
      for (const key of this.fallbackStore.keys()) {
        this.fallbackStore.delete(key);
        removed++;
        if (removed >= excess) break;
      }
    }
  }

  private async getStoreKey(key: string): Promise<string | null> {
    if (this.isRedisConnected && this.redisClient && typeof this.redisClient.get === 'function') {
      try {
        return await this.redisClient.get(key);
      } catch (err) {
        this.logger.warn(`Redis get failed, falling back to local store: ${err}`);
      }
    }

    const entry = this.fallbackStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.fallbackStore.delete(key);
      return null;
    }
    return entry.payload;
  }

  private async atomicGetAndDel(key: string): Promise<string | null> {
    if (this.isRedisConnected && this.redisClient) {
      try {
        // Lua script for atomic get-and-delete
        const script = `
          local val = redis.call('GET', KEYS[1])
          if val then
            redis.call('DEL', KEYS[1])
          end
          return val
        `;
        const res = (await this.redisClient.eval(script, 1, key)) as string | null;
        return res;
      } catch (err) {
        this.logger.warn(`Redis eval failed, falling back to local store: ${err}`);
      }
    }

    const entry = this.fallbackStore.get(key);
    if (!entry) return null;
    this.fallbackStore.delete(key);
    if (entry.expiresAt <= Date.now()) {
      return null;
    }
    return entry.payload;
  }

  private async setStoreKey(key: string, payload: string, ttlSeconds: number): Promise<void> {
    if (this.isRedisConnected && this.redisClient) {
      try {
        await this.redisClient.set(key, payload, 'EX', ttlSeconds);
        return;
      } catch (err) {
        this.logger.warn(`Redis set failed, saving to fallback store: ${err}`);
      }
    }
    if (this.fallbackStore.size >= FALLBACK_STORE_EVICT_THRESHOLD) {
      this.evictExpiredFallbackEntries();
    }
    this.fallbackStore.set(key, {
      payload,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  private async deleteStoreKey(key: string): Promise<void> {
    if (this.isRedisConnected && this.redisClient) {
      try {
        await this.redisClient.del(key);
        return;
      } catch (err) {
        this.logger.warn(`Redis del failed, deleting from fallback store: ${err}`);
      }
    }
    this.fallbackStore.delete(key);
  }

  private parseDuration(duration: string): number {
    const match = duration.match(/^(\d+)([smhd])$/);
    if (!match) return 7 * 24 * 60 * 60 * 1000;
    const value = parseInt(match[1], 10);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return value * (multipliers[unit] || 1000);
  }
}
