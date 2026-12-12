import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectModel, InjectConnection } from '@nestjs/mongoose';
import { Model, Connection, Types } from 'mongoose';
import { randomInt } from 'crypto';
import * as argon2 from 'argon2';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import {
  StudentProfile,
  StudentProfileDocument,
} from 'src/database/schemas/student-profile.schema';
import {
  TeacherProfile,
  TeacherProfileDocument,
} from 'src/database/schemas/teacher-profile.schema';
import { Course, CourseDocument } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentDocument } from 'src/database/schemas/enrollment.schema';
import { EnrollmentStatus, UserRole, UserStatus } from 'src/database/schemas/enums';
import { getEffectiveRoles, hasRole, isAdminActor } from 'src/common/utils/role.util';
import { AuthService, PASSWORD_ARGON2_OPTIONS } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto, UpdateUserStatusDto, UpdateOwnProfileDto } from './dto/update-user.dto';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';

export interface PaginatedUsers {
  items: Partial<UserDocument>[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AdminResetPasswordResult {
  userId: string;
  email: string;
  temporaryPassword: string;
  mustChangePassword: boolean;
  revokedAllSessions: boolean;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(StudentProfile.name)
    private studentProfileModel: Model<StudentProfileDocument>,
    @InjectModel(TeacherProfile.name)
    private teacherProfileModel: Model<TeacherProfileDocument>,
    @Optional() @InjectConnection() private readonly connection?: Connection,
    @Optional()
    @Inject(forwardRef(() => AuthService))
    private readonly authService?: AuthService,
    @Optional() private readonly auditService?: AuditService,
    @Optional()
    @InjectModel(Course.name)
    private readonly courseModel?: Model<CourseDocument>,
    @Optional()
    @InjectModel(Enrollment.name)
    private readonly enrollmentModel?: Model<EnrollmentDocument>,
  ) {}

  private async execOptionalQuery<T>(query: any): Promise<T> {
    if (!query) return query;
    return typeof query.exec === 'function' ? await query.exec() : await query;
  }

  async resolveTeacherEnrolledStudentIdSet(actor?: UserDocument): Promise<Set<string> | null> {
    if (!actor || isAdminActor(actor) || !hasRole(actor, UserRole.TEACHER)) {
      return null;
    }
    if (
      !this.courseModel ||
      !this.enrollmentModel ||
      typeof this.courseModel.find !== 'function' ||
      typeof this.enrollmentModel.find !== 'function'
    ) {
      return new Set<string>();
    }
    const courseQuery = this.courseModel.find({ teacherId: actor._id });
    const courseSelected =
      typeof courseQuery?.select === 'function' ? courseQuery.select('_id') : courseQuery;
    const teacherCourses: any[] = (await this.execOptionalQuery(courseSelected)) || [];
    if (teacherCourses.length === 0) {
      return new Set<string>();
    }
    const courseIds = teacherCourses.map((c) => c._id);
    const enrQuery = this.enrollmentModel.find({
      courseId: { $in: courseIds },
      status: EnrollmentStatus.ACTIVE,
    });
    const enrSelected =
      typeof enrQuery?.select === 'function' ? enrQuery.select('studentId') : enrQuery;
    const enrollments: any[] = (await this.execOptionalQuery(enrSelected)) || [];
    return new Set(
      enrollments.map((e) => {
        const sid = e?.studentId?._id ?? e?.studentId;
        return sid instanceof Types.ObjectId ? sid.toHexString() : String(sid ?? '');
      }),
    );
  }

  private async runInTransaction<T>(work: (session?: any) => Promise<T>): Promise<T> {
    if (typeof this.connection?.startSession !== 'function') {
      return await work(undefined);
    }

    const session = await this.connection.startSession();
    try {
      if (typeof session?.withTransaction === 'function') {
        let result!: T;
        await session.withTransaction(async () => {
          result = await work(session);
        });
        return result;
      }
      return await work(session);
    } finally {
      if (typeof session?.endSession === 'function') {
        await session.endSession();
      }
    }
  }

  async create(createUserDto: CreateUserDto): Promise<UserDocument> {
    const normalizedEmail = createUserDto.email.toLowerCase().trim();
    const existing = await this.userModel
      .findOne({ email: normalizedEmail })
      .exec();

    if (existing) {
      throw new ConflictException('Email already exists');
    }

    const passwordHash = await argon2.hash(
      createUserDto.password,
      PASSWORD_ARGON2_OPTIONS,
    );

    const dedupedRoles =
      Array.isArray(createUserDto.roles) && createUserDto.roles.length > 0
        ? Array.from(new Set(createUserDto.roles))
        : undefined;
    const effectiveRole =
      createUserDto.role ||
      (dedupedRoles && dedupedRoles[0]) ||
      UserRole.STUDENT;
    const effectiveRoles = dedupedRoles ?? [effectiveRole];

    try {
      return await this.runInTransaction(async (session) => {
        const saveOptions = session ? { session } : undefined;
        const user = new this.userModel({
          ...createUserDto,
          role: effectiveRole,
          roles: effectiveRoles,
          email: normalizedEmail,
          passwordHash,
        });

        const savedUser = await user.save(saveOptions);

        // Create profile(s) for all assigned roles (supports multi-role accounts)
        if (effectiveRoles.includes(UserRole.STUDENT)) {
          await new this.studentProfileModel({ userId: savedUser._id }).save(saveOptions);
        }
        if (effectiveRoles.includes(UserRole.TEACHER)) {
          await new this.teacherProfileModel({ userId: savedUser._id }).save(saveOptions);
        }

        return savedUser;
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        throw new ConflictException('Email already exists');
      }
      throw err;
    }
  }

  async findAll(
    page = 1,
    limit = 20,
    role?: UserRole,
    status?: UserStatus,
    search?: string,
    _actor?: UserDocument,
  ): Promise<PaginatedUsers> {
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 20)));

    const filter: Record<string, unknown> = {};
    const andClauses: Record<string, unknown>[] = [];
    if (role) {
      andClauses.push({ $or: [{ role }, { roles: role }] });
    }
    if (status) filter['status'] = status;
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      andClauses.push({
        $or: [
          { fullName: { $regex: escaped, $options: 'i' } },
          { email: { $regex: escaped, $options: 'i' } },
        ],
      });
    }
    if (andClauses.length === 1) {
      Object.assign(filter, andClauses[0]);
    } else if (andClauses.length > 1) {
      filter['$and'] = andClauses;
    }

    const [items, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select('-passwordHash')
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .sort({ createdAt: -1 })
        .exec(),
      this.userModel.countDocuments(filter).exec(),
    ]);

    const enrolledSet = await this.resolveTeacherEnrolledStudentIdSet(_actor);
    const actorIdStr =
      _actor?._id instanceof Types.ObjectId
        ? _actor._id.toHexString()
        : _actor?._id
          ? String(_actor._id)
          : '';

    const sanitizedItems = items.map((u) => {
      const sanitized = this.sanitize(u) as Record<string, unknown>;
      if (
        enrolledSet !== null &&
        String(sanitized['id']) !== actorIdStr &&
        !enrolledSet.has(String(sanitized['id']))
      ) {
        delete sanitized['phone'];
      }
      return sanitized;
    });

    return {
      items: sanitizedItems as any,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  async listActiveTeachers(search?: string): Promise<PaginatedUsers> {
    const teacherRoleClause = {
      $or: [
        { role: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
        { roles: { $in: [UserRole.TEACHER, UserRole.ADMIN] } },
      ],
    };
    const filter: Record<string, unknown> = {
      status: UserStatus.ACTIVE,
    };
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter['$and'] = [
        teacherRoleClause,
        {
          $or: [
            { fullName: { $regex: escaped, $options: 'i' } },
            { email: { $regex: escaped, $options: 'i' } },
          ],
        },
      ];
    } else {
      Object.assign(filter, teacherRoleClause);
    }

    const items = await this.userModel
      .find(filter)
      .select('-passwordHash')
      .limit(100)
      .sort({ fullName: 1 })
      .exec();

    const sanitizedItems = items.map((u) => this.sanitize(u));

    const total = sanitizedItems.length;
    const limit = 100;
    return {
      items: sanitizedItems as any,
      total,
      page: 1,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findById(id: string): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('User not found');
    }
    const user = await this.userModel.findById(id).select('-passwordHash').exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase().trim() }).exec();
  }

  private async ensureRoleProfiles(
    userId: Types.ObjectId,
    roles: UserRole[],
  ): Promise<void> {
    const upsertProfile = async (profileModel: any) => {
      if (!profileModel) return;
      if (typeof profileModel.updateOne === 'function') {
        const q = profileModel.updateOne(
          { userId },
          { $setOnInsert: { userId } },
          { upsert: true },
        );
        if (typeof q?.exec === 'function') {
          await q.exec();
        } else {
          await q;
        }
        return;
      }
      if (typeof profileModel === 'function') {
        try {
          await new profileModel({ userId }).save();
        } catch (err: any) {
          if (err?.code !== 11000) {
            throw err;
          }
        }
      }
    };

    if (roles.includes(UserRole.STUDENT)) {
      await upsertProfile(this.studentProfileModel);
    }
    if (roles.includes(UserRole.TEACHER)) {
      await upsertProfile(this.teacherProfileModel);
    }
  }

  async update(
    id: string,
    updateDto: UpdateUserDto,
    actor?: UserDocument,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('User not found');
    }
    const actorId = actor?._id ? String(actor._id) : undefined;
    const isSelf = Boolean(actorId && actorId === id);

    const updatePayload: Record<string, unknown> = { ...updateDto };
    const normalizedRoles =
      Array.isArray(updateDto.roles) && updateDto.roles.length > 0
        ? Array.from(new Set(updateDto.roles))
        : updateDto.role
          ? [updateDto.role]
          : undefined;

    if (isSelf) {
      if (updateDto.status && updateDto.status !== UserStatus.ACTIVE) {
        throw new BadRequestException('Không thể tự khóa hoặc vô hiệu hóa tài khoản đang đăng nhập.');
      }
      if (normalizedRoles && !normalizedRoles.includes(UserRole.ADMIN)) {
        throw new BadRequestException('Không thể tự gỡ quyền Quản trị viên của chính bạn.');
      }
    }

    if (normalizedRoles && normalizedRoles.length > 0) {
      updatePayload.role = updateDto.role || normalizedRoles[0];
      updatePayload.roles = normalizedRoles;
    } else {
      delete updatePayload.roles;
    }

    const hasSecurityFieldInDto =
      updateDto.role !== undefined ||
      updateDto.roles !== undefined ||
      updateDto.status !== undefined ||
      updateDto.email !== undefined;

    let existingUser: UserDocument | null = null;
    if (hasSecurityFieldInDto) {
      const findQuery = this.userModel.findById(id);
      const selected =
        typeof (findQuery as any)?.select === 'function'
          ? (findQuery as any).select('-passwordHash')
          : findQuery;
      existingUser =
        typeof (selected as any)?.exec === 'function'
          ? await (selected as any).exec()
          : await (selected as any);
      if (!existingUser) {
        throw new NotFoundException('User not found');
      }
    }

    if (updateDto.email !== undefined) {
      const normalizedEmail = updateDto.email.toLowerCase().trim();
      updatePayload.email = normalizedEmail;
      if (!existingUser || normalizedEmail !== existingUser.email) {
        const dup = await this.userModel
          .findOne({ email: normalizedEmail, _id: { $ne: new Types.ObjectId(id) } })
          .exec();
        if (dup) {
          throw new ConflictException('Email already exists');
        }
      }
    }

    const prevRoles = existingUser ? getEffectiveRoles(existingUser) : [];
    const roleChanged =
      Boolean(existingUser) &&
      updatePayload.role !== undefined &&
      updatePayload.role !== existingUser!.role;
    const rolesChanged =
      Boolean(existingUser) &&
      normalizedRoles !== undefined &&
      (normalizedRoles.length !== prevRoles.length ||
        normalizedRoles.some((r, idx) => r !== prevRoles[idx]));
    const statusChanged =
      Boolean(existingUser) &&
      updateDto.status !== undefined &&
      updateDto.status !== existingUser!.status;
    const emailChanged =
      Boolean(existingUser) &&
      updatePayload.email !== undefined &&
      updatePayload.email !== existingUser!.email;

    const shouldRevokeSessions =
      roleChanged || rolesChanged || statusChanged || emailChanged;

    const mongoUpdate: Record<string, unknown> = { $set: updatePayload };
    if (shouldRevokeSessions) {
      mongoUpdate.$inc = { tokenVersion: 1 };
    }

    const user = await this.userModel
      .findByIdAndUpdate(id, mongoUpdate, { new: true, runValidators: true })
      .select('-passwordHash')
      .exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (normalizedRoles && normalizedRoles.length > 0) {
      const resolvedUserId =
        user._id instanceof Types.ObjectId ? user._id : new Types.ObjectId(id);
      await this.ensureRoleProfiles(resolvedUserId, normalizedRoles);
    }

    if (shouldRevokeSessions) {
      if (this.authService) {
        await this.authService.revokeAllUserSessions(id);
      }
      await this.auditService?.log({
        action: 'ADMIN_USER_UPDATED',
        entityType: 'User',
        entityId: user._id as Types.ObjectId,
        actorId: (actor?._id ?? (actor as { id?: Types.ObjectId | string } | undefined)?.id) as
          | Types.ObjectId
          | string
          | undefined,
        metadata: {
          roleChanged,
          rolesChanged,
          statusChanged,
          emailChanged,
          role: user.role,
          roles: getEffectiveRoles(user),
          status: user.status,
        },
      });
    }

    return user;
  }

  async updateStatus(
    id: string,
    dto: UpdateUserStatusDto,
    actor?: UserDocument,
  ): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('User not found');
    }
    if (actor?._id && String(actor._id) === id && dto.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Không thể tự khóa hoặc vô hiệu hóa tài khoản đang đăng nhập.');
    }
    const user = await this.userModel
      .findByIdAndUpdate(
        id,
        { $set: { status: dto.status }, $inc: { tokenVersion: 1 } },
        { new: true, runValidators: true },
      )
      .select('-passwordHash')
      .exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (this.authService) {
      await this.authService.revokeAllUserSessions(id);
    }

    await this.auditService?.log({
      action: 'ADMIN_USER_STATUS_UPDATED',
      entityType: 'User',
      entityId: user._id as Types.ObjectId,
      actorId: (actor?._id ?? (actor as { id?: Types.ObjectId | string } | undefined)?.id) as
        | Types.ObjectId
        | string
        | undefined,
      metadata: {
        status: dto.status,
      },
    });

    return user;
  }

  async updateOwnProfile(id: string, dto: UpdateOwnProfileDto): Promise<Partial<UserDocument>> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('User not found');
    }
    const updatePayload: Record<string, unknown> = {};
    if (dto.fullName !== undefined) {
      updatePayload.fullName = dto.fullName.trim();
    }
    if (dto.phone !== undefined) {
      updatePayload.phone = dto.phone.trim() || undefined;
    }

    const user = await this.userModel
      .findByIdAndUpdate(id, { $set: updatePayload }, { new: true, runValidators: true })
      .select('-passwordHash')
      .exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.sanitize(user);
  }

  generateTemporaryPassword(): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const special = '!@#$%&*+=';
    const all = upper + lower + digits + special;

    const chars = [
      upper[randomInt(0, upper.length)],
      lower[randomInt(0, lower.length)],
      digits[randomInt(0, digits.length)],
      special[randomInt(0, special.length)],
    ];

    for (let i = chars.length; i < 14; i++) {
      chars.push(all[randomInt(0, all.length)]);
    }

    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(0, i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }

    return `IELTS-${chars.join('')}`;
  }

  async adminResetUserPassword(
    targetUserId: string,
    dto: AdminResetPasswordDto = {},
    actor?: UserDocument,
  ): Promise<AdminResetPasswordResult> {
    if (!Types.ObjectId.isValid(targetUserId)) {
      throw new BadRequestException('Invalid user ID');
    }

    const user = await this.userModel.findById(targetUserId).exec();
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const effectiveRoles = getEffectiveRoles(user);
    const isAdminTarget = effectiveRoles.includes(UserRole.ADMIN);
    const isAllowedTarget =
      !isAdminTarget &&
      (effectiveRoles.includes(UserRole.STUDENT) || effectiveRoles.includes(UserRole.TEACHER));

    if (!isAllowedTarget) {
      throw new ForbiddenException({
        code: 'ADMIN_RESET_ROLE_NOT_ALLOWED',
        message: 'Chỉ được cấp lại mật khẩu trực tiếp cho tài khoản học viên hoặc giảng viên.',
      });
    }

    let temporaryPassword: string;
    if (dto?.newPassword !== undefined && dto?.newPassword !== null) {
      const trimmed = typeof dto.newPassword === 'string' ? dto.newPassword.trim() : '';
      if (trimmed.length < 8) {
        throw new BadRequestException('Mật khẩu mới phải có ít nhất 8 ký tự.');
      }
      if (trimmed.length > 128) {
        throw new BadRequestException('Mật khẩu mới không được vượt quá 128 ký tự.');
      }
      temporaryPassword = trimmed;
    } else {
      temporaryPassword = this.generateTemporaryPassword();
    }

    user.passwordHash = await argon2.hash(temporaryPassword, PASSWORD_ARGON2_OPTIONS);
    user.mustChangePassword = dto?.requirePasswordChange ?? true;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();

    const userId =
      typeof (user._id as Types.ObjectId | undefined)?.toHexString === 'function'
        ? (user._id as Types.ObjectId).toHexString()
        : String(user._id);

    let revokedAllSessions = false;
    if (this.authService) {
      await this.authService.revokeAllUserSessions(userId);
      revokedAllSessions = true;
    }

    const auditAction = effectiveRoles.includes(UserRole.TEACHER)
      ? 'ADMIN_RESET_TEACHER_PASSWORD'
      : 'ADMIN_RESET_STUDENT_PASSWORD';

    await this.auditService?.log({
      action: auditAction,
      entityType: 'User',
      entityId: user._id as Types.ObjectId,
      actorId: (actor?._id ?? (actor as { id?: Types.ObjectId | string } | undefined)?.id) as
        | Types.ObjectId
        | string
        | undefined,
      metadata: {
        targetRole: user.role,
        targetRoles: effectiveRoles,
        mustChangePassword: user.mustChangePassword,
        reason: dto?.reason?.trim() || undefined,
      },
    });

    return {
      userId,
      email: user.email,
      temporaryPassword,
      mustChangePassword: user.mustChangePassword,
      revokedAllSessions,
    };
  }

  async sanitizeForViewer(
    user: UserDocument,
    viewer?: UserDocument,
  ): Promise<Partial<UserDocument>> {
    const sanitized = this.sanitize(user) as Record<string, unknown>;
    const enrolledSet = await this.resolveTeacherEnrolledStudentIdSet(viewer);
    const viewerIdStr =
      viewer?._id instanceof Types.ObjectId
        ? viewer._id.toHexString()
        : viewer?._id
          ? String(viewer._id)
          : '';
    if (
      enrolledSet !== null &&
      String(sanitized['id']) !== viewerIdStr &&
      !enrolledSet.has(String(sanitized['id']))
    ) {
      delete sanitized['phone'];
    }
    return sanitized as unknown as Partial<UserDocument>;
  }

  sanitize(user: UserDocument): Partial<UserDocument> {
    const obj = user.toObject() as unknown as Record<string, unknown>;
    delete obj['passwordHash'];
    obj['id'] = (user._id as Types.ObjectId).toHexString();
    const persistedRoles = Array.isArray(obj['roles'])
      ? (obj['roles'] as UserRole[]).filter(Boolean)
      : [];
    obj['roles'] = persistedRoles.length > 0 ? persistedRoles : [obj['role']];
    obj['timezone'] = 'Asia/Ho_Chi_Minh';
    obj['mustChangePassword'] = Boolean(user.mustChangePassword);
    return obj as unknown as Partial<UserDocument>;
  }
}

