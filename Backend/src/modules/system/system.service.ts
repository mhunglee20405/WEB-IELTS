import {
  Injectable,
  BadRequestException,
  ConflictException,
  UnauthorizedException,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ClientSession, Types } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  AcademicPolicyRuntimeConfig,
  DEFAULT_ACADEMIC_POLICY,
  getRuntimeAcademicSettings,
  setRuntimeAcademicSettings,
} from 'src/common/constants';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  SystemSettings,
  SystemSettingsDocument,
} from 'src/database/schemas/system-settings.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';
import { PASSWORD_ARGON2_OPTIONS } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { BootstrapAdminDto } from './dto/bootstrap-admin.dto';
import { UpdateAcademicSettingsDto } from './dto/update-academic-settings.dto';

export interface SetupStatusResponse {
  isInitialized: boolean;
  adminCount: number;
  totalUsers: number;
  requiresSetupToken: boolean;
}

@Injectable()
export class SystemService implements OnModuleInit {
  private readonly logger = new Logger(SystemService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly configService: ConfigService,
    @Optional()
    @InjectModel(SystemSettings.name)
    private readonly settingsModel?: Model<SystemSettingsDocument>,
    @Optional()
    private readonly auditService?: AuditService,
  ) {}

  /**
   * Resolves all deterministic candidate paths for the .bootstrap-token file.
   * Ensures that regardless of whether the process is started from root (D:\WEB-IELTS)
   * or Backend (D:\WEB-IELTS\Backend), the token file is always recognized identically.
   */
  public getCandidateTokenPaths(): string[] {
    const candidatePaths: string[] = [];

    // 1. Explicit environment variable if provided
    const envPath = this.configService.get<string>('BOOTSTRAP_TOKEN_FILE') || process.env.BOOTSTRAP_TOKEN_FILE;
    if (envPath && envPath.trim()) {
      candidatePaths.push(path.resolve(envPath.trim()));
    }

    // 2. Canonical Backend directory: resolved from __dirname (works in both src/ and dist/)
    const backendDir = path.resolve(__dirname, '../../..');
    candidatePaths.push(path.resolve(backendDir, '.bootstrap-token'));

    // 3. Workspace root (parent of Backend)
    const workspaceRoot = path.resolve(backendDir, '..');
    candidatePaths.push(path.resolve(workspaceRoot, '.bootstrap-token'));

    // 4. Current working directory fallback
    candidatePaths.push(path.resolve(process.cwd(), '.bootstrap-token'));

    // Deduplicate while preserving order
    return Array.from(new Set(candidatePaths));
  }

  async onModuleInit(): Promise<void> {
    try {
      const adminCount = await this.userModel
        .countDocuments({ $or: [{ role: UserRole.ADMIN }, { roles: UserRole.ADMIN }] })
        .exec();
      if (adminCount === 0) {
        this.ensureBootstrapToken();
      }
      await this.getAcademicSettings();
    } catch {
      // Database might still be connecting on bootstrap
    }
  }

  async getAcademicSettings(): Promise<AcademicPolicyRuntimeConfig> {
    if (this.settingsModel && typeof this.settingsModel.findOne === 'function') {
      const q = this.settingsModel.findOne({ key: 'academic_policy' });
      const doc = typeof (q as any)?.exec === 'function' ? await (q as any).exec() : await q;
      if (doc) {
        return setRuntimeAcademicSettings({
          dailyOpenTimeHm: doc.dailyOpenTimeHm || DEFAULT_ACADEMIC_POLICY.dailyOpenTimeHm,
          dailyWindowHours: doc.dailyWindowHours ?? DEFAULT_ACADEMIC_POLICY.dailyWindowHours,
          passScorePercent: doc.passScorePercent ?? DEFAULT_ACADEMIC_POLICY.passScorePercent,
          maxExtensionsPerMonth:
            doc.maxExtensionsPerMonth ?? DEFAULT_ACADEMIC_POLICY.maxExtensionsPerMonth,
          overduePenaltyPoints:
            doc.overduePenaltyPoints ?? DEFAULT_ACADEMIC_POLICY.overduePenaltyPoints,
          updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
        });
      }
    }
    return getRuntimeAcademicSettings();
  }

  async updateAcademicSettings(
    dto: UpdateAcademicSettingsDto,
    actor?: UserDocument,
  ): Promise<AcademicPolicyRuntimeConfig> {
    const current = await this.getAcademicSettings();

    const nextOpenTimeHm = dto.dailyOpenTimeHm ?? current.dailyOpenTimeHm;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(nextOpenTimeHm)) {
      throw new BadRequestException(
        'Giờ mở bài tập hằng ngày phải theo định dạng HH:mm (00:00 - 23:59)',
      );
    }

    const nextWindowHours =
      dto.dailyWindowHours !== undefined ? Number(dto.dailyWindowHours) : current.dailyWindowHours;
    if (!Number.isInteger(nextWindowHours) || nextWindowHours < 1 || nextWindowHours > 168) {
      throw new BadRequestException('Thời lượng cửa sổ làm bài phải từ 1 đến 168 giờ');
    }

    const nextPassScore =
      dto.passScorePercent !== undefined ? Number(dto.passScorePercent) : current.passScorePercent;
    if (Number.isNaN(nextPassScore) || nextPassScore < 1 || nextPassScore > 100) {
      throw new BadRequestException('Ngưỡng qua bài phải nằm trong khoảng 1% đến 100%');
    }

    const nextMaxExt =
      dto.maxExtensionsPerMonth !== undefined
        ? Number(dto.maxExtensionsPerMonth)
        : current.maxExtensionsPerMonth;
    if (!Number.isInteger(nextMaxExt) || nextMaxExt < 0 || nextMaxExt > 20) {
      throw new BadRequestException('Hạn mức xin gia hạn mỗi tháng phải từ 0 đến 20 lượt');
    }

    const nextPenalty =
      dto.overduePenaltyPoints !== undefined
        ? Number(dto.overduePenaltyPoints)
        : current.overduePenaltyPoints;
    if (!Number.isInteger(nextPenalty) || nextPenalty < 0 || nextPenalty > 10) {
      throw new BadRequestException('Mức điểm phạt quá hạn phải từ 0 đến 10 điểm');
    }

    let updatedAtIso = new Date().toISOString();

    if (
      this.settingsModel &&
      typeof this.settingsModel.findOneAndUpdate === 'function'
    ) {
      const updatePayload: Record<string, unknown> = {
        key: 'academic_policy',
        dailyOpenTimeHm: nextOpenTimeHm,
        dailyWindowHours: nextWindowHours,
        passScorePercent: nextPassScore,
        maxExtensionsPerMonth: nextMaxExt,
        overduePenaltyPoints: nextPenalty,
      };
      if (actor?._id) {
        updatePayload['updatedBy'] =
          actor._id instanceof Types.ObjectId
            ? actor._id
            : new Types.ObjectId(String(actor._id));
      }

      const updQuery = this.settingsModel.findOneAndUpdate(
        { key: 'academic_policy' },
        { $set: updatePayload },
        { upsert: true, new: true },
      );
      const saved =
        typeof (updQuery as any)?.exec === 'function'
          ? await (updQuery as any).exec()
          : await updQuery;
      if (saved?.updatedAt) {
        updatedAtIso = new Date(saved.updatedAt).toISOString();
      }
    }

    const nextConfig = setRuntimeAcademicSettings({
      dailyOpenTimeHm: nextOpenTimeHm,
      dailyWindowHours: nextWindowHours,
      passScorePercent: nextPassScore,
      maxExtensionsPerMonth: nextMaxExt,
      overduePenaltyPoints: nextPenalty,
      updatedAt: updatedAtIso,
    });

    if (this.auditService && actor?._id) {
      this.auditService
        .log({
          action: 'SYSTEM_ACADEMIC_SETTINGS_UPDATED',
          entityType: 'SystemSettings',
          actorId: actor._id,
          metadata: { ...nextConfig },
        })
        .catch(() => undefined);
    }

    return nextConfig;
  }

  /**
   * Retrieves or generates a secure one-time bootstrap authorization token.
   * If SETUP_TOKEN is configured in env, uses it.
   * Otherwise, loads or generates a 32-char token and synchronizes it across candidate locations.
   */
  public ensureBootstrapToken(): string {
    const configuredToken = this.configService.get<string>('SETUP_TOKEN') || process.env.SETUP_TOKEN;
    if (configuredToken && configuredToken.trim().length > 0) {
      return configuredToken.trim();
    }

    const candidatePaths = this.getCandidateTokenPaths();
    let existingToken = '';

    // Check candidate paths in priority order for an existing valid token
    for (const filePath of candidatePaths) {
      if (fs.existsSync(filePath)) {
        try {
          const content = fs.readFileSync(filePath, 'utf8').trim();
          if (content.length > 0) {
            existingToken = content;
            break;
          }
        } catch {
          // Continue to next path
        }
      }
    }

    const token = existingToken || crypto.randomBytes(16).toString('hex');

    // Synchronize the token across candidate paths so any working directory or user reference sees the exact same token
    for (const filePath of candidatePaths) {
      try {
        const dir = path.dirname(filePath);
        if (fs.existsSync(dir)) {
          let currentContent = '';
          if (fs.existsSync(filePath)) {
            currentContent = fs.readFileSync(filePath, 'utf8').trim();
          }
          if (currentContent !== token) {
            fs.writeFileSync(filePath, token, { mode: 0o600, encoding: 'utf8' });
          }
        }
      } catch (err: any) {
        this.logger.warn(`Could not sync bootstrap token to ${filePath}: ${err.message}`);
      }
    }

    if (!existingToken) {
      this.logger.warn(
        `🛡️ [SECURITY] Uninitialized system detected! Generated one-time bootstrap token at: ${candidatePaths[0]}`,
      );
    }

    return token;
  }

  /**
   * Check if system has already been initialized with an administrator.
   */
  async getSetupStatus(): Promise<SetupStatusResponse> {
    const [adminCount, totalUsers] = await Promise.all([
      this.userModel
        .countDocuments({ $or: [{ role: UserRole.ADMIN }, { roles: UserRole.ADMIN }] })
        .exec(),
      this.userModel.countDocuments({}).exec(),
    ]);

    return {
      isInitialized: adminCount > 0,
      adminCount,
      totalUsers,
      requiresSetupToken: true,
    };
  }

  /**
   * Atomically bootstrap the initial Administrator.
   * Permanently fails if an administrator already exists.
   */
  async bootstrapAdmin(
    dto: BootstrapAdminDto,
    headerToken?: string,
  ): Promise<{ success: boolean; message: string; user: Record<string, unknown> }> {
    // 1. Strict one-time bootstrap lock: check if ANY administrator already exists
    const adminCount = await this.userModel
      .countDocuments({ $or: [{ role: UserRole.ADMIN }, { roles: UserRole.ADMIN }] })
      .exec();
    if (adminCount > 0) {
      this.logger.warn(`Blocked bootstrap attempt: Administrator already exists in database.`);
      throw new ConflictException(
        'Hệ thống đã có quản trị viên. Chức năng khởi tạo ban đầu bị khóa vĩnh viễn vì lý do an toàn.',
      );
    }

    // 2. Mandatory one-time authorization guard on uninitialized system
    const expectedToken = this.ensureBootstrapToken();
    const providedToken = (headerToken || dto.setupToken || '').trim();

    let isTokenValid = false;
    if (providedToken.length > 0 && providedToken.length === expectedToken.length) {
      try {
        isTokenValid = crypto.timingSafeEqual(
          Buffer.from(providedToken, 'utf8'),
          Buffer.from(expectedToken, 'utf8'),
        );
      } catch {
        isTokenValid = false;
      }
    }

    if (!isTokenValid) {
      this.logger.warn(`Rejected unauthorized bootstrap attempt from anonymous user (Invalid or missing setupToken).`);
      throw new UnauthorizedException(
        'Mã ủy quyền khởi tạo (Setup Token) không hợp lệ hoặc không được cung cấp. Vui lòng lấy mã từ biến môi trường SETUP_TOKEN hoặc tệp .bootstrap-token trên máy chủ.',
      );
    }

    // 3. Strict one-time bootstrap transaction with concurrency guard
    let session: ClientSession | null = null;
    const db = this.userModel.db;
    const hasTransactions = typeof db.startSession === 'function';

    if (hasTransactions) {
      try {
        session = await db.startSession();
        session.startTransaction();
      } catch {
        session = null;
      }
    }

    try {
      const adminQuery = this.userModel.findOne({
        $or: [{ role: UserRole.ADMIN }, { roles: UserRole.ADMIN }],
      });
      if (session) adminQuery.session(session);
      const existingAdmin = await adminQuery.exec();

      if (existingAdmin) {
        this.logger.warn(`Blocked bootstrap attempt: Administrator already exists in database.`);
        throw new ConflictException(
          'Hệ thống đã có quản trị viên. Chức năng khởi tạo ban đầu bị khóa vĩnh viễn vì lý do an toàn.',
        );
      }

      // 3. Normalize email and check uniqueness
      const normalizedEmail = dto.email.toLowerCase().trim();
      const emailQuery = this.userModel.findOne({ email: normalizedEmail });
      if (session) emailQuery.session(session);
      const existingEmail = await emailQuery.exec();

      if (existingEmail) {
        throw new ConflictException('Email này đã được sử dụng bởi một tài khoản khác trong hệ thống.');
      }

      // 4. Secure bounded 19MB Argon2id password hash
      const hashedPassword = await argon2.hash(dto.password, PASSWORD_ARGON2_OPTIONS);

      // 5. Persist initial Administrator
      const adminUser = new this.userModel({
        email: normalizedEmail,
        fullName: dto.fullName.trim(),
        passwordHash: hashedPassword,
        role: UserRole.ADMIN,
        roles: [UserRole.ADMIN],
        status: UserStatus.ACTIVE,
        phone: dto.phone?.trim() || undefined,
      });

      if (session) {
        await adminUser.save({ session });
        await session.commitTransaction();
      } else {
        await adminUser.save();
      }

      this.logger.log(`Initial System Administrator successfully created: ${normalizedEmail} (ID: ${adminUser._id})`);

      // 6. Secure cleanup of temporary one-time bootstrap token files across all candidate locations
      for (const filePath of this.getCandidateTokenPaths()) {
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
            this.logger.log(`Temporary bootstrap token file removed after successful initialization: ${filePath}`);
          } catch {
            // Non-critical
          }
        }
      }

      return {
        success: true,
        message: 'Khởi tạo Quản trị viên ban đầu thành công. Bạn có thể đăng nhập ngay.',
        user: {
          id: adminUser._id.toString(),
          email: adminUser.email,
          fullName: adminUser.fullName,
          role: adminUser.role,
          roles: Array.isArray(adminUser.roles) && adminUser.roles.length > 0 ? adminUser.roles : [adminUser.role],
          status: adminUser.status,
        },
      };
    } catch (err) {
      if (session && session.inTransaction()) {
        try {
          await session.abortTransaction();
        } catch {
          // Ignore
        }
      }
      throw err;
    } finally {
      if (session) {
        try {
          await session.endSession();
        } catch {
          // Ignore
        }
      }
    }
  }
}
