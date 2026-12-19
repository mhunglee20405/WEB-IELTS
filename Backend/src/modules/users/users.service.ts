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
import {
  StudentStudyDaily,
  StudentStudyDailyDocument,
} from 'src/database/schemas/student-study-daily.schema';
import { Lesson, LessonDocument } from 'src/database/schemas/lesson.schema';
import {
  ExtensionRequest,
  ExtensionRequestDocument,
} from 'src/database/schemas/extension-request.schema';
import {
  PenaltyTransaction,
  PenaltyTransactionDocument,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentAssignment,
  StudentAssignmentDocument,
} from 'src/database/schemas/student-assignment.schema';
import {
  Assignment,
  AssignmentDocument,
} from 'src/database/schemas/assignment.schema';
import {
  CourseStatus,
  EnrollmentStatus,
  LessonStatus,
  StudentAssignmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';
import { getRuntimeAcademicSettings } from 'src/common/constants';
import { leanIfAvailable } from 'src/common/utils/mongoose.util';
import { createVnMonthBounds, formatVnDateTime } from 'src/common/utils/timezone.util';
import { getEffectiveRoles, hasRole, isAdminActor } from 'src/common/utils/role.util';
import { computeStudyStreaks } from '../study-sessions/study-sessions.service';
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

export interface TeacherStudentRosterItem {
  studentId: string;
  fullName: string;
  email: string;
  phone?: string;
  status: UserStatus;
  courses: Array<{
    id: string;
    code: string;
    title: string;
  }>;
  currentStreakDays: number;
  entryBand: number | null;
  currentBand: number | null;
  targetBand: number | null;
  monthPassedAssignments: number;
  monthTotalAssignments: number;
  courseAbsencesCount: number;
  monthActivePenalties: number;
  monthExtensionsUsed: number;
  monthExtensionsLimit: number;
}

export interface PaginatedTeacherStudentRoster {
  items: TeacherStudentRosterItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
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
    @Optional()
    @InjectModel(StudentStudyDaily.name)
    private readonly studyDailyModel?: Model<StudentStudyDailyDocument>,
    @Optional()
    @InjectModel(Lesson.name)
    private readonly lessonModel?: Model<LessonDocument>,
    @Optional()
    @InjectModel(ExtensionRequest.name)
    private readonly extensionModel?: Model<ExtensionRequestDocument>,
    @Optional()
    @InjectModel(PenaltyTransaction.name)
    private readonly penaltyModel?: Model<PenaltyTransactionDocument>,
    @Optional()
    @InjectModel(StudentAssignment.name)
    private readonly studentAssignmentModel?: Model<StudentAssignmentDocument>,
    @Optional()
    @InjectModel(Assignment.name)
    private readonly assignmentModel?: Model<AssignmentDocument>,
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
    const requestedEntryBand = updateDto.entryBand as number | null | undefined;
    delete updatePayload.entryBand;
    if (requestedEntryBand !== undefined && requestedEntryBand !== null) {
      if (
        typeof requestedEntryBand !== 'number' ||
        !Number.isFinite(requestedEntryBand) ||
        requestedEntryBand < 0 ||
        requestedEntryBand > 9 ||
        Math.abs(requestedEntryBand * 2 - Math.round(requestedEntryBand * 2)) >= 1e-9
      ) {
        throw new BadRequestException(
          'entryBand must be a valid IELTS band between 0 and 9 in 0.5 increments',
        );
      }
    }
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

    if (
      requestedEntryBand !== undefined &&
      this.studentProfileModel &&
      typeof this.studentProfileModel.updateOne === 'function'
    ) {
      const resolvedUserId =
        user._id instanceof Types.ObjectId ? user._id : new Types.ObjectId(id);
      if (requestedEntryBand === null) {
        const profileUpdate = this.studentProfileModel.updateOne(
          { userId: resolvedUserId },
          { $unset: { entryBand: '' } },
          { upsert: false },
        );
        await this.execOptionalQuery(profileUpdate);
      } else if (getEffectiveRoles(user).includes(UserRole.STUDENT)) {
        const profileUpdate = this.studentProfileModel.updateOne(
          { userId: resolvedUserId },
          {
            $set: { entryBand: requestedEntryBand },
            $setOnInsert: { userId: resolvedUserId },
          },
          { upsert: true },
        );
        await this.execOptionalQuery(profileUpdate);
      }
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

  /**
   * Return 7-column student roster metrics scoped to Teacher's courses (or Admin scope).
   */
  async getTeacherStudentRoster(
    actor: UserDocument,
    query: {
      courseId?: string;
      search?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<PaginatedTeacherStudentRoster> {
    const safePage = Math.max(1, Math.floor(Number(query.page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 20)));
    const monthExtensionsLimit = getRuntimeAcademicSettings().maxExtensionsPerMonth;
    const emptyResult: PaginatedTeacherStudentRoster = {
      items: [],
      total: 0,
      page: safePage,
      limit: safeLimit,
      totalPages: 1,
    };

    if (!actor || (!isAdminActor(actor) && !hasRole(actor, UserRole.TEACHER))) {
      throw new ForbiddenException('Insufficient permissions');
    }

    const extractId = (ref: unknown): string => {
      if (!ref) return '';
      if (ref instanceof Types.ObjectId) return ref.toHexString();
      if (typeof ref === 'object' && ref !== null) {
        if ('toHexString' in ref && typeof (ref as { toHexString?: unknown }).toHexString === 'function') {
          return (ref as { toHexString: () => string }).toHexString();
        }
        if ('_id' in ref) {
          return extractId((ref as { _id: unknown })._id);
        }
      }
      return String(ref);
    };

    if (!this.courseModel || typeof this.courseModel.find !== 'function' || !this.enrollmentModel || typeof this.enrollmentModel.find !== 'function') {
      return emptyResult;
    }

    const isAdmin = isAdminActor(actor);
    const actorIdStr = extractId(actor._id);
    const courseFilter: Record<string, unknown> = {};
    if (query.courseId) {
      if (!Types.ObjectId.isValid(query.courseId)) {
        throw new BadRequestException('Invalid course ID');
      }
      courseFilter['_id'] = new Types.ObjectId(query.courseId);
    } else if (!isAdmin) {
      courseFilter['teacherId'] = actor._id;
      courseFilter['status'] = { $ne: CourseStatus.ARCHIVED };
    } else {
      courseFilter['status'] = { $ne: CourseStatus.ARCHIVED };
    }

    const courseQuery = this.courseModel.find(courseFilter);
    const courseSel =
      typeof (courseQuery as any)?.select === 'function'
        ? (courseQuery as any).select('_id code title teacherId status')
        : courseQuery;
    const rawCourses: any[] = (await this.execOptionalQuery(leanIfAvailable(courseSel))) || [];

    if (query.courseId) {
      if (rawCourses.length === 0) {
        throw new NotFoundException('Course not found');
      }
      if (!isAdmin && extractId(rawCourses[0]?.teacherId) !== actorIdStr) {
        throw new ForbiddenException('You do not have access to this course');
      }
    }

    if (rawCourses.length === 0) {
      return emptyResult;
    }

    const courseMetaMap = new Map<string, { id: string; code: string; title: string }>();
    const courseObjectIds: Types.ObjectId[] = [];
    for (const c of rawCourses) {
      const cid = extractId(c?._id);
      if (!cid || !Types.ObjectId.isValid(cid)) continue;
      courseObjectIds.push(new Types.ObjectId(cid));
      courseMetaMap.set(cid, {
        id: cid,
        code: String(c?.code ?? ''),
        title: String(c?.title ?? ''),
      });
    }
    if (courseObjectIds.length === 0) {
      return emptyResult;
    }

    const enrQuery = this.enrollmentModel.find({
      courseId: { $in: courseObjectIds },
      status: EnrollmentStatus.ACTIVE,
    });
    const enrSel =
      typeof (enrQuery as any)?.select === 'function'
        ? (enrQuery as any).select('courseId studentId')
        : enrQuery;
    const enrollments: any[] = (await this.execOptionalQuery(leanIfAvailable(enrSel))) || [];

    const coursesByStudent = new Map<string, Array<{ id: string; code: string; title: string }>>();
    const studentObjectIds: Types.ObjectId[] = [];
    const seenStudentIds = new Set<string>();
    for (const e of enrollments) {
      const sid = extractId(e?.studentId);
      const cid = extractId(e?.courseId);
      const meta = courseMetaMap.get(cid);
      if (!sid || !meta || !Types.ObjectId.isValid(sid)) continue;
      if (!seenStudentIds.has(sid)) {
        seenStudentIds.add(sid);
        studentObjectIds.push(new Types.ObjectId(sid));
      }
      const list = coursesByStudent.get(sid) ?? [];
      if (!list.some((c) => c.id === meta.id)) {
        list.push(meta);
        coursesByStudent.set(sid, list);
      }
    }

    if (studentObjectIds.length === 0) {
      return emptyResult;
    }

    const userFilter: Record<string, unknown> = { _id: { $in: studentObjectIds } };
    if (query.search && query.search.trim()) {
      const escaped = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      userFilter['$or'] = [
        { fullName: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const usersQuery = this.userModel.find(userFilter);
    const usersSel =
      typeof (usersQuery as any)?.select === 'function'
        ? (usersQuery as any).select('-passwordHash')
        : usersQuery;
    const rawUsers: any[] = (await this.execOptionalQuery(leanIfAvailable(usersSel))) || [];
    const sortedUsers = [...rawUsers].sort((a, b) =>
      String(a?.fullName ?? '').localeCompare(String(b?.fullName ?? ''), 'vi'),
    );

    const total = sortedUsers.length;
    const startIdx = (safePage - 1) * safeLimit;
    const pageUsers = sortedUsers.slice(startIdx, startIdx + safeLimit);
    const pageStudentObjectIds = pageUsers
      .map((u) => extractId(u?._id ?? u?.id))
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));

    if (pageStudentObjectIds.length === 0) {
      return {
        items: [],
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      };
    }

    const now = new Date();
    const todayVn = formatVnDateTime(now).slice(0, 10);
    const { startOfMonth, endOfMonth } = createVnMonthBounds(now);
    const monthStartKey = formatVnDateTime(startOfMonth).slice(0, 10);
    const monthEndKey = formatVnDateTime(endOfMonth).slice(0, 10);

    const [profiles, dailyDocs, lessonDocs, assignmentDocs, penaltyDocs, extensionDocs] =
      await Promise.all([
        this.studentProfileModel && typeof this.studentProfileModel.find === 'function'
          ? this.execOptionalQuery<any[]>(
              leanIfAvailable(
                this.studentProfileModel.find({ userId: { $in: pageStudentObjectIds } }),
              ),
            )
          : Promise.resolve([]),
        this.studyDailyModel && typeof this.studyDailyModel.find === 'function'
          ? (() => {
              const q = this.studyDailyModel.find({
                studentId: { $in: pageStudentObjectIds },
                studySeconds: { $gt: 0 },
              });
              const sel =
                typeof (q as any)?.select === 'function'
                  ? (q as any).select('studentId dateVn studySeconds')
                  : q;
              return this.execOptionalQuery<any[]>(leanIfAvailable(sel));
            })()
          : Promise.resolve([]),
        this.lessonModel && typeof this.lessonModel.find === 'function'
          ? (() => {
              const q = this.lessonModel.find({
                courseId: { $in: courseObjectIds },
                deletedAt: null,
                status: { $ne: LessonStatus.CANCELLED },
              });
              const sel =
                typeof (q as any)?.select === 'function'
                  ? (q as any).select('courseId status deletedAt absentStudentIds')
                  : q;
              return this.execOptionalQuery<any[]>(leanIfAvailable(sel));
            })()
          : Promise.resolve([]),
        this.assignmentModel && typeof this.assignmentModel.find === 'function'
          ? (() => {
              const q = this.assignmentModel.find({
                courseId: { $in: courseObjectIds },
                status: { $nin: ['archived', 'draft'] },
                $or: [
                  { assignedDate: { $gte: monthStartKey, $lte: monthEndKey } },
                  { deadlineAt: { $gte: startOfMonth, $lte: endOfMonth } },
                ],
              });
              const sel =
                typeof (q as any)?.select === 'function'
                  ? (q as any).select('_id courseId assignedDate deadlineAt status')
                  : q;
              return this.execOptionalQuery<any[]>(leanIfAvailable(sel));
            })()
          : Promise.resolve([]),
        this.penaltyModel && typeof this.penaltyModel.find === 'function'
          ? this.execOptionalQuery<any[]>(
              leanIfAvailable(
                this.penaltyModel.find({
                  studentId: { $in: pageStudentObjectIds },
                  deltaPoints: { $gt: 0 },
                  isReversed: false,
                  createdAt: { $gte: startOfMonth, $lte: endOfMonth },
                }),
              ),
            )
          : Promise.resolve([]),
        this.extensionModel && typeof this.extensionModel.find === 'function'
          ? this.execOptionalQuery<any[]>(
              leanIfAvailable(
                this.extensionModel.find({
                  studentId: { $in: pageStudentObjectIds },
                  createdAt: { $gte: startOfMonth, $lte: endOfMonth },
                }),
              ),
            )
          : Promise.resolve([]),
      ]);

    const monthAssignmentIds: Types.ObjectId[] = [];
    for (const asg of assignmentDocs || []) {
      if (asg?.status === 'archived' || asg?.status === 'draft') continue;
      const aid = extractId(asg?._id);
      if (aid && Types.ObjectId.isValid(aid)) {
        monthAssignmentIds.push(new Types.ObjectId(aid));
      }
    }

    const studentAssignmentDocs: any[] =
      monthAssignmentIds.length > 0 &&
      this.studentAssignmentModel &&
      typeof this.studentAssignmentModel.find === 'function'
        ? (await this.execOptionalQuery<any[]>(
            leanIfAvailable(
              this.studentAssignmentModel.find({
                assignmentId: { $in: monthAssignmentIds },
                studentId: { $in: pageStudentObjectIds },
              }),
            ),
          )) || []
        : [];

    const profileMap = new Map<string, any>();
    for (const p of profiles || []) {
      const sid = extractId(p?.userId);
      if (sid) profileMap.set(sid, p);
    }

    const studyByStudent = new Map<string, Array<{ dateVn: string; studySeconds: number }>>();
    for (const doc of dailyDocs || []) {
      const sid = extractId(doc?.studentId);
      if (!sid || typeof doc?.dateVn !== 'string') continue;
      const list = studyByStudent.get(sid) ?? [];
      list.push({ dateVn: doc.dateVn, studySeconds: Math.max(0, Number(doc?.studySeconds ?? 0)) });
      studyByStudent.set(sid, list);
    }

    const absencesByStudent = new Map<string, number>();
    for (const lesson of lessonDocs || []) {
      if (lesson?.deletedAt || lesson?.status === LessonStatus.CANCELLED) continue;
      const absentIds =
        (lesson as { absentStudentIds?: unknown[] }).absentStudentIds ?? [];
      for (const rawId of absentIds) {
        const sid = extractId(rawId);
        if (sid) absencesByStudent.set(sid, (absencesByStudent.get(sid) ?? 0) + 1);
      }
    }

    const passedByStudent = new Map<string, number>();
    const totalAsgByStudent = new Map<string, number>();
    for (const sa of studentAssignmentDocs) {
      if (sa?.status === StudentAssignmentStatus.EXCUSED) continue;
      const sid = extractId(sa?.studentId);
      if (!sid) continue;
      totalAsgByStudent.set(sid, (totalAsgByStudent.get(sid) ?? 0) + 1);
      if (sa?.isTargetAchieved || sa?.status === StudentAssignmentStatus.PASSED) {
        passedByStudent.set(sid, (passedByStudent.get(sid) ?? 0) + 1);
      }
    }

    const penaltiesByStudent = new Map<string, number>();
    for (const p of penaltyDocs || []) {
      if (p?.isReversed) continue;
      const pts = Number(p?.deltaPoints ?? 0);
      if (pts <= 0) continue;
      const sid = extractId(p?.studentId);
      if (sid) penaltiesByStudent.set(sid, (penaltiesByStudent.get(sid) ?? 0) + pts);
    }

    const extensionsByStudent = new Map<string, number>();
    for (const ext of extensionDocs || []) {
      const sid = extractId(ext?.studentId);
      if (sid) extensionsByStudent.set(sid, (extensionsByStudent.get(sid) ?? 0) + 1);
    }

    const items: TeacherStudentRosterItem[] = pageUsers.map((u) => {
      const sid = extractId(u?._id ?? u?.id);
      const profile = profileMap.get(sid);
      const { currentStreakDays } = computeStudyStreaks(
        studyByStudent.get(sid) ?? [],
        todayVn,
      );
      return {
        studentId: sid,
        fullName: String(u?.fullName ?? ''),
        email: String(u?.email ?? ''),
        ...(typeof u?.phone === 'string' && u.phone.trim() ? { phone: u.phone } : {}),
        status: (u?.status ?? UserStatus.ACTIVE) as UserStatus,
        courses: coursesByStudent.get(sid) ?? [],
        currentStreakDays,
        entryBand: typeof profile?.entryBand === 'number' ? profile.entryBand : null,
        currentBand: typeof profile?.currentBand === 'number' ? profile.currentBand : null,
        targetBand: typeof profile?.targetBand === 'number' ? profile.targetBand : null,
        monthPassedAssignments: passedByStudent.get(sid) ?? 0,
        monthTotalAssignments: totalAsgByStudent.get(sid) ?? 0,
        courseAbsencesCount: absencesByStudent.get(sid) ?? 0,
        monthActivePenalties: penaltiesByStudent.get(sid) ?? 0,
        monthExtensionsUsed: extensionsByStudent.get(sid) ?? 0,
        monthExtensionsLimit,
      };
    });

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    };
  }
}

