import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { JWT_COOKIE_NAME } from 'src/common/constants';
import { UserRole, UserStatus } from 'src/database/schemas/enums';
import { UserDocument } from 'src/database/schemas/user.schema';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { RefreshTokenDto } from './dto/refresh-token.dto';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.fakesig`;
}

describe('AuthController — Package B HttpOnly Refresh & Role Cookies', () => {
  let authService: jest.Mocked<Partial<AuthService>>;
  let mockRes: any;

  const sampleUser = {
    _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
    fullName: 'Teacher Admin',
    email: 'teacher@ielts.local',
    role: UserRole.TEACHER,
    roles: [UserRole.TEACHER, UserRole.ADMIN],
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  beforeEach(() => {
    authService = {
      login: jest.fn(),
      refresh: jest.fn(),
      logout: jest.fn(),
      changeEmail: jest.fn(),
      changePassword: jest.fn(),
    };

    mockRes = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    };
  });

  describe('RefreshTokenDto validation', () => {
    it('allows empty object {} when refresh token is sent via HttpOnly cookie', async () => {
      const dto = plainToInstance(RefreshTokenDto, {});
      const errors = await validate(dto);
      expect(errors).toEqual([]);
    });

    it('allows explicit string refreshToken in body and rejects non-string', async () => {
      const validDto = plainToInstance(RefreshTokenDto, { refreshToken: 'tid.secret' });
      expect(await validate(validDto)).toEqual([]);

      const badDto = plainToInstance(RefreshTokenDto, { refreshToken: 12345 });
      const errors = await validate(badDto);
      expect(errors.map((e) => e.property)).toContain('refreshToken');
    });
  });

  describe('POST /auth/login', () => {
    it('sets HttpOnly refresh_token and non-HttpOnly web_ielts_role cookies while returning response body', async () => {
      const configService = {
        get: jest.fn((key: string) => {
          if (key === 'nodeEnv') return 'production';
          if (key === 'jwt.refreshExpiresIn') return '14d';
          return undefined;
        }),
      } as unknown as ConfigService;

      (authService.login as jest.Mock).mockResolvedValue({
        accessToken: 'acc-1',
        refreshToken: 'rt-login-1',
        expiresIn: '15m',
        user: {
          id: '507f1f77bcf86cd799439011',
          role: UserRole.TEACHER,
          roles: [UserRole.TEACHER, UserRole.ADMIN],
        },
      });

      const controller = new AuthController(authService as AuthService, configService);
      const res = await controller.login(
        { email: 'teacher@ielts.local', password: 'Password@123' },
        mockRes,
      );

      expect(res.accessToken).toBe('acc-1');
      const expectedMaxAge = 14 * 24 * 60 * 60 * 1000;
      expect(mockRes.cookie).toHaveBeenCalledWith(JWT_COOKIE_NAME, 'rt-login-1', {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: expectedMaxAge,
      });
      expect(mockRes.cookie).toHaveBeenCalledWith('web_ielts_role', 'teacher,admin', {
        httpOnly: false,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: expectedMaxAge,
      });
    });

    it('still works when called without Express res or configService in unit tests', async () => {
      (authService.login as jest.Mock).mockResolvedValue({
        accessToken: 'acc-1',
        refreshToken: 'rt-login-1',
        expiresIn: '15m',
        user: { id: '507f1f77bcf86cd799439011', role: UserRole.STUDENT },
      });

      const controller = new AuthController(authService as AuthService);
      const res = await controller.login({
        email: 'student@ielts.local',
        password: 'Password@123',
      });
      expect(res.refreshToken).toBe('rt-login-1');
    });
  });

  describe('POST /auth/refresh', () => {
    it('reads refresh_token from req.cookies when body is empty and rotates cookies', async () => {
      const newAccessJwt = makeFakeJwt({
        sub: '507f1f77bcf86cd799439011',
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT],
      });
      (authService.refresh as jest.Mock).mockResolvedValue({
        accessToken: newAccessJwt,
        refreshToken: 'rt-rotated-2',
        expiresIn: '15m',
      });

      const controller = new AuthController(authService as AuthService);
      const mockReq: any = { cookies: { [JWT_COOKIE_NAME]: 'rt-cookie-1' } };

      const result = await controller.refresh({}, mockReq, mockRes);

      expect(authService.refresh).toHaveBeenCalledWith('rt-cookie-1');
      expect(result.refreshToken).toBe('rt-rotated-2');
      expect(mockRes.cookie).toHaveBeenCalledWith(
        JWT_COOKIE_NAME,
        'rt-rotated-2',
        expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/',
          maxAge: 7 * 24 * 60 * 60 * 1000,
        }),
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        'web_ielts_role',
        'student',
        expect.objectContaining({
          httpOnly: false,
          sameSite: 'lax',
          path: '/',
        }),
      );
    });

    it('clears auth cookies and throws UnauthorizedException when neither body nor cookie has token', async () => {
      const controller = new AuthController(authService as AuthService);
      const mockReq: any = { cookies: {} };

      await expect(controller.refresh({}, mockReq, mockRes)).rejects.toThrow(
        new UnauthorizedException('Refresh token is required'),
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(JWT_COOKIE_NAME, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
      });
      expect(mockRes.clearCookie).toHaveBeenCalledWith('web_ielts_role', {
        httpOnly: false,
        secure: false,
        sameSite: 'lax',
        path: '/',
      });
      expect(authService.refresh).not.toHaveBeenCalled();
    });

    it('clears auth cookies and rethrows when authService.refresh throws UnauthorizedException', async () => {
      (authService.refresh as jest.Mock).mockRejectedValue(
        new UnauthorizedException('Invalid or expired refresh token'),
      );
      const controller = new AuthController(authService as AuthService);
      const mockReq: any = { cookies: { [JWT_COOKIE_NAME]: 'expired-rt' } };

      await expect(controller.refresh({}, mockReq, mockRes)).rejects.toThrow(UnauthorizedException);
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        JWT_COOKIE_NAME,
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        'web_ielts_role',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes refresh token from cookie when body is empty and clears both cookies', async () => {
      (authService.logout as jest.Mock).mockResolvedValue(undefined);
      const controller = new AuthController(authService as AuthService);
      const mockReq: any = { cookies: { [JWT_COOKIE_NAME]: 'rt-cookie-logout' } };

      const result = await controller.logout({}, mockReq, mockRes);

      expect(authService.logout).toHaveBeenCalledWith('rt-cookie-logout');
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        JWT_COOKIE_NAME,
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        'web_ielts_role',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );
      expect(result).toEqual({ message: 'Logged out successfully' });
    });
  });

  describe('PATCH /auth/change-email & PATCH /auth/change-password', () => {
    it('sets rotated refresh_token and web_ielts_role cookies on changeEmail and changePassword', async () => {
      (authService.changeEmail as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Email updated',
        user: { id: '507f1f77bcf86cd799439011', role: UserRole.TEACHER, roles: [UserRole.TEACHER, UserRole.ADMIN] },
        tokens: { accessToken: 'acc-email', refreshToken: 'rt-email-new', expiresIn: '15m' },
      });
      (authService.changePassword as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Password updated',
        tokens: { accessToken: 'acc-pass', refreshToken: 'rt-pass-new', expiresIn: '15m' },
      });

      const controller = new AuthController(authService as AuthService);

      await controller.changeEmail(
        sampleUser,
        { newEmail: 'new@ielts.local', currentPassword: 'OldPassword@123' },
        mockRes,
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        JWT_COOKIE_NAME,
        'rt-email-new',
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        'web_ielts_role',
        'teacher,admin',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );

      mockRes.cookie.mockClear();

      await controller.changePassword(
        sampleUser,
        { currentPassword: 'OldPassword@123', newPassword: 'NewPassword@2026!' },
        mockRes,
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        JWT_COOKIE_NAME,
        'rt-pass-new',
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        'web_ielts_role',
        'teacher,admin',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );
    });
  });

  describe('Production CSRF Origin enforcement on cookie auth endpoints', () => {
    it('blocks cross-site Origin / Sec-Fetch-Site cookie refresh & logout in production while allowing trusted origins', async () => {
      const prodConfig = {
        get: jest.fn((key: string, def?: any) => {
          if (key === 'nodeEnv') return 'production';
          if (key === 'frontendUrl') return 'https://rise-ielts.edu.vn';
          if (key === 'cors.allowedOrigins') return ['https://rise-ielts.edu.vn'];
          return def;
        }),
      } as unknown as ConfigService;

      (authService.refresh as jest.Mock).mockResolvedValue({
        accessToken: makeFakeJwt({ sub: '507f1f77bcf86cd799439011', role: UserRole.STUDENT }),
        refreshToken: 'rt-ok',
        expiresIn: '15m',
      });
      (authService.logout as jest.Mock).mockResolvedValue(undefined);

      const controller = new AuthController(authService as AuthService, prodConfig);

      // Untrusted Origin on cookie refresh -> 403
      await expect(
        controller.refresh(
          {},
          {
            cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
            headers: { origin: 'https://evil.attacker.com' },
          } as any,
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Sec-Fetch-Site: cross-site on cookie logout -> 403
      await expect(
        controller.logout(
          {},
          {
            cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
            headers: { 'sec-fetch-site': 'cross-site' },
          } as any,
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Trusted Origin succeeds
      const ok = await controller.refresh(
        {},
        {
          cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
          headers: {
            origin: 'https://rise-ielts.edu.vn',
            'sec-fetch-site': 'same-origin',
          },
        } as any,
        mockRes,
      );
      expect(ok.refreshToken).toBe('rt-ok');

      // X-Forwarded-Host poisoning MUST NOT bypass Origin check (AUTH-03)
      await expect(
        controller.refresh(
          {},
          {
            cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
            headers: {
              origin: 'https://evil.attacker.com',
              'x-forwarded-host': 'evil.attacker.com',
              'x-forwarded-proto': 'https',
            },
          } as any,
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Untrusted Referer when Origin is absent -> 403
      await expect(
        controller.refresh(
          {},
          {
            cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
            headers: {
              referer: 'https://evil.attacker.com/csrf-form.html',
            },
          } as any,
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Trusted Referer when Origin is absent -> succeeds
      const okReferer = await controller.refresh(
        {},
        {
          cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
          headers: {
            referer: 'https://rise-ielts.edu.vn/student/dashboard',
          },
        } as any,
        mockRes,
      );
      expect(okReferer.refreshToken).toBe('rt-ok');

      // Development environment allows localhost/127.0.0.1 but rejects untrusted external origin
      const devController = new AuthController(authService as AuthService);
      await expect(
        devController.refresh(
          {},
          {
            cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
            headers: { origin: 'https://evil.attacker.com' },
          } as any,
          mockRes,
        ),
      ).rejects.toThrow(ForbiddenException);

      const devLocalOk = await devController.refresh(
        {},
        {
          cookies: { [JWT_COOKIE_NAME]: 'rt-cookie' },
          headers: { origin: 'http://localhost:5173' },
        } as any,
        mockRes,
      );
      expect(devLocalOk.refreshToken).toBe('rt-ok');
    });
  });
});
