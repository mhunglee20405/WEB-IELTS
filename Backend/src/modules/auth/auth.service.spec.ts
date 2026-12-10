import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { EventEmitter } from 'events';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { User } from 'src/database/schemas/user.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Reflector } from '@nestjs/core';
import * as argon2 from 'argon2';

describe('AuthService', () => {
  let authService: AuthService;
  let userModel: any;
  let auditService: any;
  let mailService: any;
  let configService: any;

  const mockUser: any = {
    _id: { toHexString: () => '507f1f77bcf86cd799439011' },
    fullName: 'Test User',
    email: 'test@example.com',
    passwordHash: '',
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    tokenVersion: 0,
    save: jest.fn().mockResolvedValue(true),
    toObject: () => mockUser,
  };

  beforeEach(async () => {
    // Pre-hash a known password
    mockUser.email = 'test@example.com';
    mockUser.fullName = 'Test User';
    mockUser.tokenVersion = 0;
    mockUser.passwordHash = await argon2.hash('password123', { type: argon2.argon2id });
    mockUser.save = jest.fn().mockResolvedValue(true);

    const mockUserModel = {
      findOne: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockUser),
        }),
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
      findById: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockUser),
        }),
        exec: jest.fn().mockResolvedValue(mockUser),
      }),
    };

    const mockAuditService = {
      log: jest.fn().mockResolvedValue(true),
    };

    const mockMailService = {
      renderTemplate: jest.fn((_key: string, payload: Record<string, any>) => ({
        subject: '[IELTS LMS] Yêu cầu đặt lại mật khẩu',
        html: `<p>${payload.resetToken}</p>`,
        text: `Token: ${payload.resetToken}`,
      })),
      sendMail: jest.fn().mockResolvedValue({ messageId: 'mock-msg-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn().mockReturnValue('mock_access_token'),
          },
        },
        {
          provide: AuditService,
          useValue: mockAuditService,
        },
        {
          provide: MailService,
          useValue: mockMailService,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: any) => {
              const config: Record<string, string> = {
                'jwt.accessSecret': 'test_access_secret_at_least_32_chars_long',
                'jwt.accessExpiresIn': '15m',
                'jwt.refreshSecret': 'test_refresh_secret_at_least_32_chars_long',
                'jwt.refreshExpiresIn': '7d',
              };
              return config[key] ?? defaultValue;
            }),
          },
        },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    userModel = module.get(getModelToken(User.name));
    auditService = module.get(AuditService);
    mailService = module.get(MailService);
    configService = module.get(ConfigService);
  });

  describe('validateUser', () => {
    it('should return user when credentials are valid', async () => {
      const user = await authService.validateUser('test@example.com', 'password123');
      expect(user).toBeDefined();
      expect(user.email).toBe('test@example.com');
    });

    it('should throw UnauthorizedException when user not found', async () => {
      userModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      await expect(
        authService.validateUser('nonexistent@example.com', 'password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when password is wrong', async () => {
      await expect(
        authService.validateUser('test@example.com', 'wrongpassword'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when user is inactive', async () => {
      const inactiveUser = { ...mockUser, status: UserStatus.INACTIVE };
      userModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(inactiveUser),
        }),
      });

      await expect(
        authService.validateUser('test@example.com', 'password123'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('login', () => {
    it('should return token pair on valid login', async () => {
      const result = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result).toHaveProperty('expiresIn');
      expect(result.accessToken).toBe('mock_access_token');
    });
  });

  describe('refresh and logout with replay prevention', () => {
    it('should refresh token pair and rotate refresh token', async () => {
      const loginResult = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      const refreshResult = await authService.refresh(loginResult.refreshToken);
      expect(refreshResult).toBeDefined();
      expect(refreshResult.accessToken).toBe('mock_access_token');
      expect(refreshResult.refreshToken).not.toBe(loginResult.refreshToken);
    });

    it('should prevent replay: reusing an already-refreshed token throws UnauthorizedException', async () => {
      const loginResult = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      await authService.refresh(loginResult.refreshToken);

      // Attempting to reuse old refresh token must be rejected
      await expect(authService.refresh(loginResult.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should revoke token on logout so subsequent refresh fails', async () => {
      const loginResult = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      await authService.logout(loginResult.refreshToken);

      // Refreshing after logout must be rejected
      await expect(authService.refresh(loginResult.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should reject malformed or non-existent refresh tokens', async () => {
      await expect(authService.refresh('invalid.fake-token')).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(authService.refresh('')).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('changeEmail', () => {
    it('should successfully change email when password is valid and email is unused', async () => {
      userModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null), // new email not in use
      });

      const result = await authService.changeEmail('507f1f77bcf86cd799439011', {
        newEmail: 'newadmin@example.com',
        currentPassword: 'password123',
      });

      expect(result.success).toBe(true);
      expect(result.user.email).toBe('newadmin@example.com');
      expect(mockUser.save).toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_EMAIL_CHANGED' }),
      );
    });

    it('should reject email change when current password is wrong', async () => {
      await expect(
        authService.changeEmail('507f1f77bcf86cd799439011', {
          newEmail: 'newadmin@example.com',
          currentPassword: 'wrongpassword',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject when new email is identical to current email', async () => {
      await expect(
        authService.changeEmail('507f1f77bcf86cd799439011', {
          newEmail: 'test@example.com',
          currentPassword: 'password123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject when new email is already in use by another account', async () => {
      userModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: 'other_user_id', email: 'taken@example.com' }),
      });

      await expect(
        authService.changeEmail('507f1f77bcf86cd799439011', {
          newEmail: 'taken@example.com',
          currentPassword: 'password123',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('changePassword', () => {
    it('should successfully change password when current password matches', async () => {
      const result = await authService.changePassword('507f1f77bcf86cd799439011', {
        currentPassword: 'password123',
        newPassword: 'BrandNewSecurePass@2026!',
      });

      expect(result.success).toBe(true);
      expect(mockUser.save).toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_PASSWORD_CHANGED' }),
      );
    });

    it('should reject password change when current password is wrong', async () => {
      await expect(
        authService.changePassword('507f1f77bcf86cd799439011', {
          currentPassword: 'wrongpassword',
          newPassword: 'BrandNewSecurePass@2026!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should reject password reuse when new password equals current password', async () => {
      await expect(
        authService.changePassword('507f1f77bcf86cd799439011', {
          currentPassword: 'password123',
          newPassword: 'password123',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('revokeAllUserSessions (Redis)', () => {
    it('scans with keyPrefix, strips prefix before get/del, preserves other users tokens, and awaits pending deletes after end', async () => {
      const stream = new EventEmitter();
      let resolveDel!: () => void;
      let delCompleted = false;
      const delPromise = new Promise<number>((resolve) => {
        resolveDel = () => {
          delCompleted = true;
          resolve(1);
        };
      });

      const mockRedisClient: any = {
        scanStream: jest.fn().mockReturnValue(stream),
        get: jest.fn(async (key: string) => {
          if (key === 'auth:refresh:t1') {
            return JSON.stringify({ userId: 'user-1', tokenHash: 'h1', family: 'f1' });
          }
          if (key === 'auth:refresh:t2') {
            return JSON.stringify({ userId: 'user-2', tokenHash: 'h2', family: 'f2' });
          }
          return null;
        }),
        del: jest.fn().mockReturnValue(delPromise),
      };

      const redisModule: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          { provide: getModelToken(User.name), useValue: userModel },
          { provide: JwtService, useValue: { sign: jest.fn() } },
          { provide: AuditService, useValue: auditService },
          { provide: ConfigService, useValue: configService },
          { provide: 'AUTH_REDIS_CLIENT', useValue: mockRedisClient },
        ],
      }).compile();

      const redisAuthService = redisModule.get<AuthService>(AuthService);
      await redisAuthService.onModuleInit();

      const revokePromise = redisAuthService.revokeAllUserSessions('user-1');
      let revokeSettled = false;
      revokePromise.then(() => {
        revokeSettled = true;
      });

      stream.emit('data', [
        'ielts:customer:auth:refresh:t1',
        'ielts:customer:auth:refresh:t2',
      ]);
      stream.emit('end');

      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));

      expect(revokeSettled).toBe(false);
      expect(delCompleted).toBe(false);

      resolveDel();
      await revokePromise;

      expect(delCompleted).toBe(true);
      expect(mockRedisClient.scanStream).toHaveBeenCalledWith({
        match: 'ielts:customer:auth:refresh:*',
        count: 100,
      });
      expect(mockRedisClient.get).toHaveBeenCalledWith('auth:refresh:t1');
      expect(mockRedisClient.get).toHaveBeenCalledWith('auth:refresh:t2');
      expect(mockRedisClient.del).toHaveBeenCalledWith('auth:refresh:t1');
      expect(mockRedisClient.del).toHaveBeenCalledWith('auth:family:f1');
      expect(mockRedisClient.del).not.toHaveBeenCalledWith('auth:refresh:t2');
      expect(mockRedisClient.del).not.toHaveBeenCalledWith('auth:family:f2');
    });

    it('resolves cleanly when scanStream emits error', async () => {
      const stream = new EventEmitter();
      const mockRedisClient: any = {
        scanStream: jest.fn().mockReturnValue(stream),
        get: jest.fn(),
        del: jest.fn(),
      };

      const redisModule: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          { provide: getModelToken(User.name), useValue: userModel },
          { provide: JwtService, useValue: { sign: jest.fn() } },
          { provide: AuditService, useValue: auditService },
          { provide: ConfigService, useValue: configService },
          { provide: 'AUTH_REDIS_CLIENT', useValue: mockRedisClient },
        ],
      }).compile();

      const redisAuthService = redisModule.get<AuthService>(AuthService);
      await redisAuthService.onModuleInit();

      const revokePromise = redisAuthService.revokeAllUserSessions('user-1');
      stream.emit('error', new Error('Redis stream failure'));
      await expect(revokePromise).resolves.toBeUndefined();
    });
  });

  describe('forgotPassword and resetPassword', () => {
    it('renders password-reset email, sends it to active user with a valid token accepted by resetPassword', async () => {
      configService.get.mockImplementation((key: string, defaultValue?: any) => {
        const config: Record<string, string> = {
          'jwt.accessSecret': 'test_access_secret_at_least_32_chars_long',
          'jwt.accessExpiresIn': '15m',
          'jwt.refreshSecret': 'test_refresh_secret_at_least_32_chars_long',
          'jwt.refreshExpiresIn': '7d',
          frontendUrl: 'https://lms.example.com/',
        };
        return config[key] ?? defaultValue;
      });

      const res = await authService.forgotPassword({ email: '  TEST@EXAMPLE.COM ' });

      expect(res.ok).toBe(true);
      expect(mailService.renderTemplate).toHaveBeenCalledWith(
        'password-reset',
        expect.objectContaining({
          fullName: 'Test User',
          expiresInMinutes: 15,
          resetToken: expect.stringMatching(/^[^.]+\.[^.]+$/),
          resetUrl: expect.stringContaining('https://lms.example.com/reset-password?token='),
        }),
      );

      const { resetToken } = mailService.renderTemplate.mock.calls[0][1];
      expect(mailService.sendMail).toHaveBeenCalledWith({
        to: 'test@example.com',
        subject: '[IELTS LMS] Yêu cầu đặt lại mật khẩu',
        html: expect.stringContaining(resetToken),
        text: expect.stringContaining(resetToken),
      });

      const resetRes = await authService.resetPassword({
        token: resetToken,
        newPassword: 'ResetPassword@2026!',
      });
      expect(resetRes.ok).toBe(true);
      expect(mockUser.save).toHaveBeenCalled();
      expect(await argon2.verify(mockUser.passwordHash, 'ResetPassword@2026!')).toBe(true);
      expect(mockUser.tokenVersion).toBe(1);
    });

    it('does not send email when user does not exist while returning non-enumerating response', async () => {
      userModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const res = await authService.forgotPassword({ email: 'missing@example.com' });

      expect(res).toEqual({
        ok: true,
        message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.',
      });
      expect(mailService.renderTemplate).not.toHaveBeenCalled();
      expect(mailService.sendMail).not.toHaveBeenCalled();
    });

    it('still returns non-enumerating ok response if sendMail fails', async () => {
      mailService.sendMail.mockRejectedValueOnce(new Error('SMTP connection refused'));

      const res = await authService.forgotPassword({ email: 'test@example.com' });

      expect(res).toEqual({
        ok: true,
        message: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi.',
      });
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_PASSWORD_RESET_REQUESTED' }),
      );
    });
  });

  describe('Sprint 0 Auth Remediation (HMAC, 19MB Argon2id, Family Replay, mustChangePassword, Redis Self-Healing)', () => {
    it('enforces @MaxLength(128) on LoginDto, ChangePasswordDto, and ResetPasswordDto and allows standard punctuation in ChangePasswordDto', async () => {
      const overlong = 'Aa1.' + 'x'.repeat(125); // 129 chars

      const badLogin = plainToInstance(LoginDto, {
        email: 'student@example.com',
        password: overlong,
      });
      expect((await validate(badLogin)).map((e) => e.property)).toContain('password');

      const badReset = plainToInstance(ResetPasswordDto, {
        token: 'valid-token.secret',
        newPassword: overlong,
      });
      expect((await validate(badReset)).map((e) => e.property)).toContain('newPassword');

      const badChange = plainToInstance(ChangePasswordDto, {
        currentPassword: overlong,
        newPassword: overlong,
      });
      const changeErrProps = (await validate(badChange)).map((e) => e.property);
      expect(changeErrProps).toEqual(expect.arrayContaining(['currentPassword', 'newPassword']));

      for (const punctuationPw of [
        'ValidPass123.',
        'ValidPass123+',
        'ValidPass123=',
        'ValidPass123~',
        'ValidPass123(ok)',
        'LongValidPass123.' + 'a'.repeat(80), // >64 and <=128 chars
      ]) {
        const dto = plainToInstance(ChangePasswordDto, {
          currentPassword: 'OldPassword123!',
          newPassword: punctuationPw,
        });
        expect(await validate(dto)).toEqual([]);
      }

      // Minor 4: ResetPasswordDto must enforce uppercase + lowercase + digit + special complexity
      for (const weakResetPw of ['alllowercase1!', 'ALLUPPERCASE1!', 'NoDigitsHere!', 'NoSpecial1234']) {
        const weakDto = plainToInstance(ResetPasswordDto, {
          token: 'valid-token.secret',
          newPassword: weakResetPw,
        });
        expect((await validate(weakDto)).map((e) => e.property)).toContain('newPassword');
      }
      const strongResetDto = plainToInstance(ResetPasswordDto, {
        token: 'valid-token.secret',
        newPassword: 'StrongReset@2026',
      });
      expect(await validate(strongResetDto)).toEqual([]);
    });

    it('uses HMAC-SHA256 (hmac: prefix) for refresh and reset tokens while maintaining backward-compat for legacy $argon2 token hashes', async () => {
      const loginRes = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });
      const [tokenId] = loginRes.refreshToken.split('.');
      const storedEntry = (authService as any).fallbackStore.get(`auth:refresh:${tokenId}`);
      expect(storedEntry).toBeDefined();
      const parsedRefresh = JSON.parse(storedEntry.payload);
      expect(parsedRefresh.tokenHash).toMatch(/^hmac:[0-9a-f]{64}$/);

      // Verify refresh succeeds with HMAC token
      const rotated = await authService.refresh(loginRes.refreshToken);
      expect(rotated.refreshToken).not.toBe(loginRes.refreshToken);

      // Verify backward compatibility with legacy $argon2 refresh token record
      const legacyTokenId = 'legacy-token-id';
      const legacyRawSecret = 'legacy-raw-secret';
      const legacyArgonHash = await argon2.hash(legacyRawSecret, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      (authService as any).fallbackStore.set(`auth:refresh:${legacyTokenId}`, {
        payload: JSON.stringify({
          userId: '507f1f77bcf86cd799439011',
          tokenHash: legacyArgonHash,
          family: 'legacy-family',
        }),
        expiresAt: Date.now() + 60_000,
      });

      const legacyRefreshed = await authService.refresh(`${legacyTokenId}.${legacyRawSecret}`);
      expect(legacyRefreshed.accessToken).toBe('mock_access_token');

      // Verify forgotPassword stores HMAC reset token hash
      await authService.forgotPassword({ email: 'test@example.com' });
      const { resetToken } = mailService.renderTemplate.mock.calls[0][1];
      const [resetId] = resetToken.split('.');
      const storedReset = (authService as any).fallbackStore.get(`auth:reset:${resetId}`);
      expect(JSON.parse(storedReset.payload).tokenHash).toMatch(/^hmac:[0-9a-f]{64}$/);
    });

    it('uses bounded 19MB Argon2id (m=19456,t=2,p=1) and clears mustChangePassword=false on changePassword and resetPassword', async () => {
      mockUser.mustChangePassword = true;
      await authService.changePassword('507f1f77bcf86cd799439011', {
        currentPassword: 'password123',
        newPassword: 'UpdatedPass2026.',
      });
      expect(mockUser.passwordHash).toContain('$argon2id$v=19$m=19456,t=2,p=1$');
      expect(mockUser.mustChangePassword).toBe(false);

      mockUser.mustChangePassword = true;
      await authService.forgotPassword({ email: 'test@example.com' });
      const { resetToken } = mailService.renderTemplate.mock.calls[0][1];
      await authService.resetPassword({
        token: resetToken,
        newPassword: 'ResetBounded2026+',
      });
      expect(mockUser.passwordHash).toContain('$argon2id$v=19$m=19456,t=2,p=1$');
      expect(mockUser.mustChangePassword).toBe(false);
    });

    it('includes mustChangePassword in AuthService.login userSummary and AuthController.me', async () => {
      mockUser.mustChangePassword = true;
      const loginRes = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });
      expect(loginRes.user.mustChangePassword).toBe(true);

      const controller = new AuthController(authService);
      const meRes = await controller.me(mockUser);
      expect((meRes as any).mustChangePassword).toBe(true);
    });

    it('detects refresh token replay on a rotated token and revokes the entire session family immediately', async () => {
      const loginRes = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      // Legitimate or attacker rotation: token1 -> token2
      const rotated = await authService.refresh(loginRes.refreshToken);
      expect(rotated.refreshToken).toBeDefined();

      // Replay of already-consumed token1 MUST fail AND revoke the active token2 in the same family
      await expect(authService.refresh(loginRes.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );

      // Subsequent attempt to use token2 from the compromised family MUST ALSO fail!
      await expect(authService.refresh(rotated.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('defaults frontendUrl to http://localhost:3000 in forgotPassword and does not block on slow SMTP sendMail', async () => {
      let resolveSlowSmtp!: (val: { messageId: string }) => void;
      mailService.sendMail.mockReturnValueOnce(
        new Promise<{ messageId: string }>((resolve) => {
          resolveSlowSmtp = resolve;
        }),
      );

      const res = await authService.forgotPassword({ email: 'test@example.com' });
      expect(res.ok).toBe(true);
      expect(mailService.renderTemplate).toHaveBeenCalledWith(
        'password-reset',
        expect.objectContaining({
          resetUrl: expect.stringMatching(
            /^http:\/\/localhost:3000\/reset-password\?token=/,
          ),
        }),
      );

      resolveSlowSmtp({ messageId: 'late-msg' });
    });

    it('evicts expired entries from fallbackStore when size exceeds 500 and toggles isRedisConnected across close/ready events', async () => {
      const store: Map<string, { payload: string; expiresAt: number }> = (authService as any)
        .fallbackStore;
      const past = Date.now() - 10_000;
      for (let i = 0; i < 505; i++) {
        store.set(`expired:${i}`, { payload: '{}', expiresAt: past });
      }
      expect(store.size).toBe(505);

      await (authService as any).setStoreKey('fresh:key', '{"ok":true}', 60);
      expect(store.size).toBe(1);
      expect(store.has('fresh:key')).toBe(true);

      // Verify Redis event self-healing on injected EventEmitter client
      const emitterRedis: any = Object.assign(new EventEmitter(), {
        set: jest.fn().mockResolvedValue('OK'),
        del: jest.fn().mockResolvedValue(1),
        get: jest.fn().mockResolvedValue(null),
        eval: jest.fn().mockResolvedValue(null),
        quit: jest.fn().mockResolvedValue('OK'),
      });

      const healingModule: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          { provide: getModelToken(User.name), useValue: userModel },
          { provide: JwtService, useValue: { sign: jest.fn().mockReturnValue('jwt') } },
          { provide: AuditService, useValue: auditService },
          { provide: ConfigService, useValue: configService },
          { provide: 'AUTH_REDIS_CLIENT', useValue: emitterRedis },
        ],
      }).compile();

      const healingAuth = healingModule.get<AuthService>(AuthService);
      await healingAuth.onModuleInit();
      expect((healingAuth as any).isRedisConnected).toBe(true);

      emitterRedis.emit('close');
      expect((healingAuth as any).isRedisConnected).toBe(false);

      emitterRedis.emit('ready');
      expect((healingAuth as any).isRedisConnected).toBe(true);
    });

    it('issues fresh rotated tokens from changePassword so post-change navigation never hits a 401 logout loop', async () => {
      mockUser.mustChangePassword = true;
      mockUser.tokenVersion = 4;
      const res: any = await authService.changePassword('507f1f77bcf86cd799439011', {
        currentPassword: 'password123',
        newPassword: 'UpdatedPass2026.',
      });
      expect(res.success).toBe(true);
      expect(res.tokens).toBeDefined();
      expect(res.tokens.accessToken).toBe('mock_access_token');
      expect(res.tokens.refreshToken).toMatch(/^[0-9a-f-]+\.[0-9a-f-]+$/i);
      expect(mockUser.tokenVersion).toBe(5);
    });

    it('surfaces multi-role arrays on login and AuthController.me and authorizes secondary roles in RolesGuard', async () => {
      mockUser.role = UserRole.TEACHER;
      mockUser.roles = [UserRole.TEACHER, UserRole.ADMIN];

      const loginRes = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });
      expect(loginRes.user.roles).toEqual([UserRole.TEACHER, UserRole.ADMIN]);

      const controller = new AuthController(authService);
      const meRes: any = await controller.me(mockUser);
      expect(meRes.roles).toEqual([UserRole.TEACHER, UserRole.ADMIN]);

      const reflector = {
        getAllAndOverride: jest.fn().mockReturnValue([UserRole.ADMIN]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);
      const ctx: any = {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({ user: { role: UserRole.TEACHER, roles: [UserRole.TEACHER, UserRole.ADMIN] } }),
        }),
      };
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('enforces JwtStrategy tokenVersion (including missing tv) and mustChangePassword path guard (AUTH-02)', async () => {
      const strategyUser: any = {
        _id: { toHexString: () => '507f1f77bcf86cd799439011' },
        email: 'temp@example.com',
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
        tokenVersion: 2,
        mustChangePassword: true,
      };
      const strategyUserModel: any = {
        findOne: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(strategyUser),
        }),
      };
      const strategy = new JwtStrategy(configService, strategyUserModel);

      // Missing tv when user.tokenVersion === 2 -> UnauthorizedException
      await expect(
        (strategy as any).validate(
          { path: '/api/v1/auth/me' },
          { sub: '507f1f77bcf86cd799439011', email: 'temp@example.com', role: UserRole.STUDENT },
        ),
      ).rejects.toThrow(UnauthorizedException);

      // Matching tv === 2 but disallowed path when mustChangePassword === true -> ForbiddenException PASSWORD_CHANGE_REQUIRED
      let caughtErr: any;
      try {
        await (strategy as any).validate(
          { originalUrl: '/api/v1/courses?page=1' },
          {
            sub: '507f1f77bcf86cd799439011',
            email: 'temp@example.com',
            role: UserRole.STUDENT,
            tv: 2,
          },
        );
      } catch (err) {
        caughtErr = err;
      }
      expect(caughtErr).toBeInstanceOf(ForbiddenException);
      expect(caughtErr.getResponse()).toEqual({
        message: 'Vui lòng đổi mật khẩu tạm thời trước khi tiếp tục.',
        code: 'PASSWORD_CHANGE_REQUIRED',
      });

      // Allowed endpoints pass when mustChangePassword === true
      for (const allowedUrl of [
        '/api/v1/auth/change-password',
        '/api/v1/auth/me',
        '/api/v1/auth/logout',
        '/api/v1/auth/refresh?foo=1',
      ]) {
        const validated = await (strategy as any).validate(
          { originalUrl: allowedUrl },
          {
            sub: '507f1f77bcf86cd799439011',
            email: 'temp@example.com',
            role: UserRole.STUDENT,
            tv: 2,
          },
        );
        expect(validated).toBe(strategyUser);
      }
    });

    it('verifies token secret before revoking on logout, redacts tokenId in warnings, and keeps full refresh TTL on auth:used marker (AUTH-04)', async () => {
      const warnSpy = jest.spyOn((authService as any).logger, 'warn');
      const loginRes = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });
      const [tokenId] = loginRes.refreshToken.split('.');

      // Forged logout with valid tokenId but wrong secret MUST NOT delete victim session!
      await authService.logout(`${tokenId}.forged-wrong-secret`);
      for (const call of warnSpy.mock.calls) {
        expect(String(call[0])).not.toContain(tokenId);
      }

      // Victim can still refresh with their genuine refreshToken
      const setSpy = jest.spyOn(authService as any, 'setStoreKey');
      const rotated = await authService.refresh(loginRes.refreshToken);
      expect(rotated.refreshToken).toBeDefined();

      // auth:used:${tokenId} TTL must match full 7d (604800s), not capped at 86400s
      const usedMarkerCall = setSpy.mock.calls.find(
        (args) => args[0] === `auth:used:${tokenId}`,
      );
      expect(usedMarkerCall).toBeDefined();
      expect(usedMarkerCall![2]).toBe(7 * 24 * 60 * 60);
    });
  });
});

