import {
  Controller,
  Post,
  Patch,
  Body,
  Get,
  Req,
  Res,
  Optional,
  UseGuards,
  HttpCode,
  HttpStatus,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { JWT_COOKIE_NAME } from 'src/common/constants';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { UserDocument } from 'src/database/schemas/user.schema';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ChangeEmailDto } from './dto/change-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

const ROLE_COOKIE_NAME = 'web_ielts_role';
const DEFAULT_REFRESH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private isProductionEnv(): boolean {
    const env = this.configService?.get<string>('nodeEnv') || process.env.NODE_ENV;
    return env === 'production';
  }

  private assertTrustedCookieOrigin(req?: Request): void {
    if (!req) {
      return;
    }

    const secFetchSite = String(req.headers?.['sec-fetch-site'] || '')
      .trim()
      .toLowerCase();
    if (secFetchSite === 'cross-site') {
      throw new ForbiddenException('Cross-site cookie authentication is not permitted');
    }

    const normalizeOrigin = (val: string) => val.trim().replace(/\/+$/, '').toLowerCase();

    let candidate = '';
    const rawOrigin = String(req.headers?.origin || '').trim();
    const rawReferer = String(req.headers?.referer || '').trim();

    if (rawOrigin) {
      candidate = normalizeOrigin(rawOrigin);
    } else if (rawReferer) {
      try {
        candidate = normalizeOrigin(new URL(rawReferer).origin);
      } catch {
        throw new ForbiddenException('Untrusted Referer header on cookie authentication');
      }
    } else {
      if (this.isProductionEnv() && secFetchSite !== 'same-origin') {
        throw new ForbiddenException('Missing Origin or Referer header on cookie authentication');
      }
      return;
    }

    const trusted = new Set<string>();
    const configuredCors = this.configService?.get<string[]>('cors.allowedOrigins', []) || [];
    for (const item of configuredCors) {
      if (item) trusted.add(normalizeOrigin(item));
    }
    const frontendUrl = this.configService?.get<string>('frontendUrl');
    if (frontendUrl) trusted.add(normalizeOrigin(frontendUrl));
    const publicApiUrl = this.configService?.get<string>('publicApiUrl');
    if (publicApiUrl) trusted.add(normalizeOrigin(publicApiUrl));

    if (trusted.has(candidate)) {
      return;
    }

    if (
      !this.isProductionEnv() &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(candidate)
    ) {
      return;
    }

    throw new ForbiddenException('Untrusted Origin header on cookie authentication');
  }

  private parseRefreshMaxAgeMs(): number {
    const raw = this.configService?.get<string>('jwt.refreshExpiresIn');
    if (!raw || typeof raw !== 'string') {
      return DEFAULT_REFRESH_MAX_AGE_MS;
    }
    const match = raw.trim().match(/^(\d+)([smhd])$/);
    if (!match) {
      return DEFAULT_REFRESH_MAX_AGE_MS;
    }
    const value = parseInt(match[1], 10);
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return value * (multipliers[match[2]] || 1000);
  }

  private extractRolesFromAccessToken(accessToken?: string): string[] | undefined {
    if (!accessToken || typeof accessToken !== 'string') {
      return undefined;
    }
    const parts = accessToken.split('.');
    if (parts.length < 2 || !parts[1]) {
      return undefined;
    }
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (Array.isArray(payload?.roles) && payload.roles.length > 0) {
        return payload.roles.map((r: unknown) => String(r));
      }
      if (typeof payload?.role === 'string' && payload.role) {
        return [payload.role];
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  setAuthCookies(
    res: Response | undefined,
    refreshToken: string | undefined,
    roles?: string[],
  ): void {
    if (!res || typeof res.cookie !== 'function') {
      return;
    }
    const isProd = this.isProductionEnv();
    const maxAge = this.parseRefreshMaxAgeMs();

    if (refreshToken) {
      res.cookie(JWT_COOKIE_NAME, refreshToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        path: '/',
        maxAge,
      });
    }

    if (roles && roles.length > 0) {
      res.cookie(ROLE_COOKIE_NAME, roles.join(','), {
        httpOnly: false,
        secure: isProd,
        sameSite: 'lax',
        path: '/',
        maxAge,
      });
    }
  }

  clearAuthCookies(res: Response | undefined): void {
    if (!res || typeof res.clearCookie !== 'function') {
      return;
    }
    const isProd = this.isProductionEnv();
    res.clearCookie(JWT_COOKIE_NAME, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
    });
    res.clearCookie(ROLE_COOKIE_NAME, {
      httpOnly: false,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Login with email and password' })
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const result = await this.authService.login(loginDto);
    const roles: string[] | undefined =
      Array.isArray(result.user?.roles) && result.user.roles.length > 0
        ? result.user.roles
        : result.user?.role
          ? [result.user.role]
          : undefined;
    this.setAuthCookies(res, result.refreshToken, roles);
    return result;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Refresh access token' })
  async refresh(
    @Body() refreshDto?: RefreshTokenDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const bodyToken = refreshDto?.refreshToken;
    const cookieToken = req?.cookies?.[JWT_COOKIE_NAME];
    if (!bodyToken && cookieToken) {
      this.assertTrustedCookieOrigin(req);
    }
    const rawToken = bodyToken || cookieToken;
    if (!rawToken) {
      this.clearAuthCookies(res);
      throw new UnauthorizedException('Refresh token is required');
    }

    try {
      const tokens = await this.authService.refresh(rawToken);
      const roles = this.extractRolesFromAccessToken(tokens.accessToken);
      this.setAuthCookies(res, tokens.refreshToken, roles);
      return tokens;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        this.clearAuthCookies(res);
      }
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logout and revoke refresh token' })
  async logout(
    @Body() body?: RefreshTokenDto,
    @Req() req?: Request,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const bodyToken = body?.refreshToken;
    const cookieToken = req?.cookies?.[JWT_COOKIE_NAME];
    if (!bodyToken && cookieToken) {
      this.assertTrustedCookieOrigin(req);
    }
    const rawToken = bodyToken || cookieToken;
    await this.authService.logout(rawToken);
    this.clearAuthCookies(res);
    return { message: 'Logged out successfully' };
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Request password reset token (non-enumerating)' })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Reset password using one-time token' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('me')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user' })
  async me(@CurrentUser() user: UserDocument) {
    return {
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
  }

  @Patch('change-email')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change login email with password confirmation' })
  async changeEmail(
    @CurrentUser() user: UserDocument,
    @Body() dto: ChangeEmailDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const userId = (user._id as Types.ObjectId).toHexString();
    const result = await this.authService.changeEmail(userId, dto);
    const roles: string[] | undefined =
      Array.isArray((result.user as any)?.roles) && (result.user as any).roles.length > 0
        ? ((result.user as any).roles as string[])
        : Array.isArray(user.roles) && user.roles.length > 0
          ? user.roles
          : user.role
            ? [user.role]
            : this.extractRolesFromAccessToken(result.tokens?.accessToken);
    this.setAuthCookies(res, result.tokens?.refreshToken, roles);
    return result;
  }

  @Patch('change-password')
  @UseGuards(AuthGuard('jwt'))
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change password with current password confirmation' })
  async changePassword(
    @CurrentUser() user: UserDocument,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const userId = (user._id as Types.ObjectId).toHexString();
    const result = await this.authService.changePassword(userId, dto);
    const roles: string[] | undefined =
      Array.isArray(user.roles) && user.roles.length > 0
        ? user.roles
        : user.role
          ? [user.role]
          : this.extractRolesFromAccessToken(result.tokens?.accessToken);
    this.setAuthCookies(res, result.tokens?.refreshToken, roles);
    return result;
  }
}
