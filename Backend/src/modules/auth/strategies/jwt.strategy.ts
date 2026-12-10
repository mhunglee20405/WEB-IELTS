import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { UserStatus } from 'src/database/schemas/enums';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  roles?: string[];
  tv?: number;
  iat?: number;
  exp?: number;
}

const MUST_CHANGE_PASSWORD_ALLOWED_SUFFIXES = [
  '/auth/change-password',
  '/auth/me',
  '/auth/logout',
  '/auth/refresh',
];

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private configService: ConfigService,
    @InjectModel(User.name) private userModel: Model<UserDocument>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('jwt.accessSecret'),
      passReqToCallback: true,
    });
  }

  async validate(reqOrPayload: any, maybePayload?: JwtPayload): Promise<UserDocument> {
    const hasRequestArg = maybePayload !== undefined;
    const req = hasRequestArg ? reqOrPayload : undefined;
    const payload: JwtPayload = hasRequestArg ? maybePayload : reqOrPayload;

    const user = await this.userModel
      .findOne({ _id: payload.sub, status: UserStatus.ACTIVE })
      .exec();

    if (!user) {
      throw new UnauthorizedException('User not found or inactive');
    }

    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException(
        'Phiên đăng nhập đã hết hạn do thay đổi thông tin xác thực. Vui lòng đăng nhập lại.',
      );
    }

    if (user.mustChangePassword === true) {
      const rawPath = String(req?.path || req?.originalUrl || req?.url || '')
        .split('?')[0]
        .replace(/\/+$/, '');
      const isAllowed = MUST_CHANGE_PASSWORD_ALLOWED_SUFFIXES.some(
        (suffix) => rawPath === suffix || rawPath.endsWith(suffix),
      );
      if (!isAllowed) {
        throw new ForbiddenException({
          message: 'Vui lòng đổi mật khẩu tạm thời trước khi tiếp tục.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
      }
    }

    return user;
  }
}

