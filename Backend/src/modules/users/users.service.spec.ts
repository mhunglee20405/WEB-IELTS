import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { HTTP_CODE_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';
import { Types } from 'mongoose';
import * as argon2 from 'argon2';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { AuthService, PASSWORD_ARGON2_OPTIONS } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { ROLES_KEY } from 'src/common/decorators/roles.decorator';
import { User } from 'src/database/schemas/user.schema';
import { StudentProfile } from 'src/database/schemas/student-profile.schema';
import { TeacherProfile } from 'src/database/schemas/teacher-profile.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';

describe('UsersService', () => {
  let service: UsersService;
  let userModel: any;

  const mockUser = {
    _id: { toHexString: () => '507f1f77bcf86cd799439011' },
    fullName: 'Test User',
    email: 'test@example.com',
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
    toObject: function () { return { ...this, passwordHash: undefined }; },
    save: jest.fn().mockResolvedValue(this),
  };

  beforeEach(async () => {
    const mockUserModelFactory = jest.fn().mockImplementation(() => ({
      ...mockUser,
      save: jest.fn().mockResolvedValue(mockUser),
    }));

    Object.assign(mockUserModelFactory, {
      findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      findById: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(mockUser) }) }),
      find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ skip: jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([mockUser]) }) }) }) }) }),
      countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(1) }),
      findByIdAndUpdate: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(mockUser) }) }),
    });

    const mockStudentProfileModel = jest.fn().mockImplementation(() => ({
      save: jest.fn().mockResolvedValue({}),
    }));

    const mockTeacherProfileModel = jest.fn().mockImplementation(() => ({
      save: jest.fn().mockResolvedValue({}),
    }));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getModelToken(User.name), useValue: mockUserModelFactory },
        { provide: getModelToken(StudentProfile.name), useValue: mockStudentProfileModel },
        { provide: getModelToken(TeacherProfile.name), useValue: mockTeacherProfileModel },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    userModel = module.get(getModelToken(User.name));
  });

  describe('create', () => {
    it('should throw ConflictException if email already exists', async () => {
      userModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockUser),
      });

      await expect(
        service.create({
          fullName: 'New User',
          email: 'test@example.com',
          password: 'password123',
          role: UserRole.STUDENT,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('should create user and student profile for student role', async () => {
      userModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      const result = await service.create({
        fullName: 'New Student',
        email: 'newstudent@example.com',
        password: 'password123',
        role: UserRole.STUDENT,
      });

      expect(result).toBeDefined();
    });
  });

  describe('findById', () => {
    it('should return user when found', async () => {
      const user = await service.findById('507f1f77bcf86cd799439011');
      expect(user).toBeDefined();
    });

    it('should throw NotFoundException for invalid ObjectId', async () => {
      await expect(service.findById('invalid-id')).rejects.toThrow(NotFoundException);
    });
  });

  describe('scoring logic', () => {
    it('scorePercent 70 should PASS', () => {
      // Business rule: PASS >= 70%
      const earnedPoints = 70;
      const totalPoints = 100;
      const scorePercent = (earnedPoints / totalPoints) * 100;
      expect(scorePercent >= 70).toBe(true);
    });

    it('scorePercent 69.999 should FAIL (use raw value, not rounded)', () => {
      const earnedPoints = 69.999;
      const totalPoints = 100;
      const scorePercent = (earnedPoints / totalPoints) * 100;
      // Must compare without rounding to prevent 69.995 false pass
      expect(scorePercent >= 70).toBe(false);
    });

    it('scorePercent 69 should FAIL', () => {
      const earnedPoints = 69;
      const totalPoints = 100;
      const scorePercent = (earnedPoints / totalPoints) * 100;
      expect(scorePercent >= 70).toBe(false);
    });
  });

  describe('updateOwnProfile', () => {
    it('should update fullName and phone and return sanitized user', async () => {
      const updatedMock = {
        ...mockUser,
        fullName: 'Updated Name',
        phone: '0987654321',
        toObject: function () { return { ...this, passwordHash: undefined }; },
      };
      userModel.findByIdAndUpdate.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(updatedMock),
        }),
      });

      const res = await service.updateOwnProfile('507f1f77bcf86cd799439011', {
        fullName: 'Updated Name',
        phone: '0987654321',
      });

      expect(res).toBeDefined();
      expect(res.fullName).toBe('Updated Name');
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439011',
        { $set: { fullName: 'Updated Name', phone: '0987654321' } },
        { new: true, runValidators: true },
      );
    });

    it('should throw NotFoundException for invalid id', async () => {
      await expect(
        service.updateOwnProfile('invalid-id', { fullName: 'Test' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('create transactional integrity & duplicate handling', () => {
    it('wraps user.save and student/teacher profile.save inside a MongoDB transaction when connection is available', async () => {
      const mockSession = {
        withTransaction: jest.fn().mockImplementation(async (cb: any) => await cb()),
        endSession: jest.fn().mockResolvedValue(true),
      };
      const connectionMock = {
        startSession: jest.fn().mockResolvedValue(mockSession),
      };

      const savedUserId = new Types.ObjectId();
      const userSaveMock = jest.fn().mockResolvedValue({
        _id: savedUserId,
        email: 'tx@example.com',
        role: UserRole.TEACHER,
      });
      const txUserModel: any = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        _id: savedUserId,
        save: userSaveMock,
      }));
      txUserModel.findOne = jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      const studentSaveMock = jest.fn().mockResolvedValue({});
      const txStudentProfileModel = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        save: studentSaveMock,
      }));

      const teacherSaveMock = jest.fn().mockResolvedValue({});
      const txTeacherProfileModel = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        save: teacherSaveMock,
      }));

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: txUserModel },
          { provide: getModelToken(StudentProfile.name), useValue: txStudentProfileModel },
          { provide: getModelToken(TeacherProfile.name), useValue: txTeacherProfileModel },
          { provide: getConnectionToken(), useValue: connectionMock },
        ],
      }).compile();

      const txService = module.get<UsersService>(UsersService);

      await txService.create({
        fullName: 'Tx Teacher',
        email: 'tx@example.com',
        password: 'password123',
        role: UserRole.TEACHER,
      });

      expect(connectionMock.startSession).toHaveBeenCalledTimes(1);
      expect(mockSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(userSaveMock).toHaveBeenCalledWith({ session: mockSession });
      expect(teacherSaveMock).toHaveBeenCalledWith({ session: mockSession });
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    });

    it('catches MongoDB E11000 duplicate key error on concurrent duplicate email and throws ConflictException', async () => {
      const dupErr = Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
      const userSaveMock = jest.fn().mockRejectedValue(dupErr);
      const dupUserModel: any = jest.fn().mockImplementation((dto: any) => ({
        ...dto,
        save: userSaveMock,
      }));
      dupUserModel.findOne = jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: dupUserModel },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: jest.fn().mockImplementation(() => ({ save: jest.fn() })),
          },
          {
            provide: getModelToken(TeacherProfile.name),
            useValue: jest.fn().mockImplementation(() => ({ save: jest.fn() })),
          },
        ],
      }).compile();

      const dupService = module.get<UsersService>(UsersService);

      await expect(
        dupService.create({
          fullName: 'Race User',
          email: 'race@example.com',
          password: 'password123',
          role: UserRole.STUDENT,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('sanitize', () => {
    it('includes mustChangePassword boolean and strips passwordHash', () => {
      const userWithoutFlag = {
        _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
        fullName: 'Student A',
        email: 'a@example.com',
        role: UserRole.STUDENT,
        passwordHash: 'secret-hash',
        toObject: function () {
          return {
            _id: this._id,
            fullName: this.fullName,
            email: this.email,
            role: this.role,
            passwordHash: this.passwordHash,
          };
        },
      } as any;

      const sanitizedDefault = service.sanitize(userWithoutFlag);
      expect(sanitizedDefault.passwordHash).toBeUndefined();
      expect((sanitizedDefault as any).mustChangePassword).toBe(false);

      const userWithFlag = {
        ...userWithoutFlag,
        mustChangePassword: true,
        toObject: function () {
          return {
            _id: this._id,
            fullName: this.fullName,
            email: this.email,
            role: this.role,
            mustChangePassword: true,
          };
        },
      } as any;

      const sanitizedTrue = service.sanitize(userWithFlag);
      expect((sanitizedTrue as any).mustChangePassword).toBe(true);
    });
  });

  describe('generateTemporaryPassword', () => {
    it('generates IELTS- prefixed 20-char complex password (14 random chars) with >70 bits entropy and upper+lower+digit+special', () => {
      for (let i = 0; i < 20; i++) {
        const pw = service.generateTemporaryPassword();
        expect(pw).toMatch(/^IELTS-[A-Za-z0-9!@#$%&*+=]{14}$/);
        expect(pw).toHaveLength(20);
        const randomPart = pw.slice('IELTS-'.length);
        expect(randomPart).toMatch(/[A-Z]/);
        expect(randomPart).toMatch(/[a-z]/);
        expect(randomPart).toMatch(/\d/);
        expect(randomPart).toMatch(/[!@#$%&*+=]/);
        expect(randomPart).not.toMatch(/[O0I1l]/);
      }
    });
  });

  describe('adminResetUserPassword', () => {
    let resetService: UsersService;
    let resetUserModel: any;
    let authServiceMock: { revokeAllUserSessions: jest.Mock };
    let auditServiceMock: { log: jest.Mock };
    const adminActor = {
      _id: new Types.ObjectId('507f1f77bcf86cd799439099'),
      role: UserRole.ADMIN,
      email: 'admin@example.com',
    } as any;

    beforeEach(async () => {
      resetUserModel = {
        findById: jest.fn(),
      };
      authServiceMock = {
        revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
      };
      auditServiceMock = {
        log: jest.fn().mockResolvedValue({}),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: resetUserModel },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: jest.fn().mockImplementation(() => ({ save: jest.fn() })),
          },
          {
            provide: getModelToken(TeacherProfile.name),
            useValue: jest.fn().mockImplementation(() => ({ save: jest.fn() })),
          },
          { provide: AuthService, useValue: authServiceMock },
          { provide: AuditService, useValue: auditServiceMock },
        ],
      }).compile();

      resetService = module.get<UsersService>(UsersService);
    });

    it('auto-generates temporary password for STUDENT, hashes with argon2id, increments tokenVersion, revokes sessions, and logs audit without password', async () => {
      const studentId = '507f1f77bcf86cd799439021';
      const studentDoc: any = {
        _id: new Types.ObjectId(studentId),
        email: 'student@example.com',
        role: UserRole.STUDENT,
        passwordHash: 'old-hash',
        tokenVersion: 2,
        mustChangePassword: false,
        save: jest.fn().mockImplementation(async () => studentDoc),
      };
      resetUserModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(studentDoc),
      });

      const result = await resetService.adminResetUserPassword(
        studentId,
        { reason: '  Học viên quên mật khẩu  ' },
        adminActor,
      );

      expect(result.userId).toBe(studentId);
      expect(result.email).toBe('student@example.com');
      expect(result.temporaryPassword).toMatch(/^IELTS-[A-Za-z0-9!@#$%&*+=]{14}$/);
      expect(result.mustChangePassword).toBe(true);
      expect(result.revokedAllSessions).toBe(true);

      expect(studentDoc.passwordHash).toMatch(/^\$argon2id\$/);
      await expect(argon2.verify(studentDoc.passwordHash, result.temporaryPassword)).resolves.toBe(
        true,
      );
      expect(studentDoc.mustChangePassword).toBe(true);
      expect(studentDoc.tokenVersion).toBe(3);
      expect(studentDoc.save).toHaveBeenCalledTimes(1);

      expect(authServiceMock.revokeAllUserSessions).toHaveBeenCalledWith(studentId);
      expect(auditServiceMock.log).toHaveBeenCalledWith({
        action: 'ADMIN_RESET_STUDENT_PASSWORD',
        entityType: 'User',
        entityId: studentDoc._id,
        actorId: adminActor._id,
        metadata: {
          targetRole: UserRole.STUDENT,
          targetRoles: [UserRole.STUDENT],
          mustChangePassword: true,
          reason: 'Học viên quên mật khẩu',
        },
      });

      const serializedAudit = JSON.stringify(auditServiceMock.log.mock.calls[0][0]);
      expect(serializedAudit).not.toContain(result.temporaryPassword);
      expect(serializedAudit).not.toContain(studentDoc.passwordHash);
    });

    it('supports TEACHER target, hashes custom password with argon2id, invalidates old password, increments tokenVersion, revokes sessions, and logs audit without password', async () => {
      const teacherId = '507f1f77bcf86cd799439029';
      const oldPasswordHash = await argon2.hash('OldTeacherPass@123', PASSWORD_ARGON2_OPTIONS);
      const teacherDoc: any = {
        _id: new Types.ObjectId(teacherId),
        email: 'teacher@example.com',
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER],
        passwordHash: oldPasswordHash,
        tokenVersion: 4,
        mustChangePassword: false,
        save: jest.fn().mockImplementation(async () => teacherDoc),
      };
      resetUserModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(teacherDoc),
      });

      const result = await resetService.adminResetUserPassword(
        teacherId,
        {
          newPassword: '  TeacherPass@2026  ',
          requirePasswordChange: false,
          reason: '  Giảng viên yêu cầu cấp lại mật khẩu  ',
        },
        adminActor,
      );

      expect(result).toEqual({
        userId: teacherId,
        email: 'teacher@example.com',
        temporaryPassword: 'TeacherPass@2026',
        mustChangePassword: false,
        revokedAllSessions: true,
      });
      await expect(argon2.verify(teacherDoc.passwordHash, 'TeacherPass@2026')).resolves.toBe(true);
      await expect(argon2.verify(teacherDoc.passwordHash, 'OldTeacherPass@123')).resolves.toBe(
        false,
      );
      expect(teacherDoc.mustChangePassword).toBe(false);
      expect(teacherDoc.tokenVersion).toBe(5);
      expect(teacherDoc.save).toHaveBeenCalledTimes(1);
      expect(authServiceMock.revokeAllUserSessions).toHaveBeenCalledWith(teacherId);
      expect(auditServiceMock.log).toHaveBeenCalledWith({
        action: 'ADMIN_RESET_TEACHER_PASSWORD',
        entityType: 'User',
        entityId: teacherDoc._id,
        actorId: adminActor._id,
        metadata: {
          targetRole: UserRole.TEACHER,
          targetRoles: [UserRole.TEACHER],
          mustChangePassword: false,
          reason: 'Giảng viên yêu cầu cấp lại mật khẩu',
        },
      });
    });

    it('accepts custom newPassword and requirePasswordChange: false', async () => {
      const studentId = '507f1f77bcf86cd799439022';
      const studentDoc: any = {
        _id: new Types.ObjectId(studentId),
        email: 'student2@example.com',
        role: UserRole.STUDENT,
        passwordHash: 'old-hash',
        save: jest.fn().mockImplementation(async () => studentDoc),
      };
      resetUserModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(studentDoc),
      });

      const result = await resetService.adminResetUserPassword(
        studentId,
        {
          newPassword: '  CustomPass@2026  ',
          requirePasswordChange: false,
        },
        adminActor,
      );

      expect(result).toEqual({
        userId: studentId,
        email: 'student2@example.com',
        temporaryPassword: 'CustomPass@2026',
        mustChangePassword: false,
        revokedAllSessions: true,
      });
      await expect(argon2.verify(studentDoc.passwordHash, 'CustomPass@2026')).resolves.toBe(true);
      expect(studentDoc.mustChangePassword).toBe(false);
      expect(studentDoc.tokenVersion).toBe(1);
    });

    it('rejects whitespace-only or < 8 chars after trim newPassword with BadRequestException', async () => {
      const studentId = '507f1f77bcf86cd799439023';
      const studentDoc: any = {
        _id: new Types.ObjectId(studentId),
        email: 'student3@example.com',
        role: UserRole.STUDENT,
        save: jest.fn(),
      };
      resetUserModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(studentDoc),
      });

      await expect(
        resetService.adminResetUserPassword(studentId, { newPassword: '        ' }, adminActor),
      ).rejects.toThrow(BadRequestException);

      await expect(
        resetService.adminResetUserPassword(studentId, { newPassword: '  short  ' }, adminActor),
      ).rejects.toThrow(BadRequestException);

      expect(studentDoc.save).not.toHaveBeenCalled();
      expect(authServiceMock.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(auditServiceMock.log).not.toHaveBeenCalled();
    });

    it.each([
      { role: UserRole.ADMIN, roles: [UserRole.ADMIN] },
      { role: UserRole.TEACHER, roles: [UserRole.TEACHER, UserRole.ADMIN] },
    ])(
      'rejects target with admin role ($roles) using ForbiddenException code ADMIN_RESET_ROLE_NOT_ALLOWED',
      async ({ role, roles }) => {
        const targetId = '507f1f77bcf86cd799439024';
        const targetDoc: any = {
          _id: new Types.ObjectId(targetId),
          email: `${role}@example.com`,
          role,
          roles,
          save: jest.fn(),
        };
        resetUserModel.findById.mockReturnValue({
          exec: jest.fn().mockResolvedValue(targetDoc),
        });

        let caught: unknown;
        try {
          await resetService.adminResetUserPassword(targetId, {}, adminActor);
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(ForbiddenException);
        expect((caught as ForbiddenException).getResponse()).toEqual({
          code: 'ADMIN_RESET_ROLE_NOT_ALLOWED',
          message: 'Chỉ được cấp lại mật khẩu trực tiếp cho tài khoản học viên hoặc giảng viên.',
        });
        expect(targetDoc.save).not.toHaveBeenCalled();
        expect(authServiceMock.revokeAllUserSessions).not.toHaveBeenCalled();
        expect(auditServiceMock.log).not.toHaveBeenCalled();
      },
    );

    it('rejects invalid ObjectId with BadRequestException and missing user with NotFoundException', async () => {
      await expect(
        resetService.adminResetUserPassword('not-valid-object-id', {}, adminActor),
      ).rejects.toThrow(BadRequestException);
      expect(resetUserModel.findById).not.toHaveBeenCalled();

      resetUserModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });
      await expect(
        resetService.adminResetUserPassword('507f1f77bcf86cd799439025', {}, adminActor),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns revokedAllSessions: false when optional AuthService and AuditService are omitted', async () => {
      const studentId = '507f1f77bcf86cd799439026';
      const studentDoc: any = {
        _id: new Types.ObjectId(studentId),
        email: 'noauth@example.com',
        role: UserRole.STUDENT,
        tokenVersion: 0,
        save: jest.fn().mockImplementation(async () => studentDoc),
      };
      userModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(studentDoc),
      });

      const result = await service.adminResetUserPassword(studentId, {}, adminActor);
      expect(result.revokedAllSessions).toBe(false);
      expect(result.mustChangePassword).toBe(true);
    });
  });

  describe('AdminResetPasswordDto & UsersController metadata', () => {
    it('validates AdminResetPasswordDto constraints', async () => {
      const emptyDto = plainToInstance(AdminResetPasswordDto, {});
      expect(await validate(emptyDto)).toEqual([]);

      const invalidDto = plainToInstance(AdminResetPasswordDto, {
        newPassword: 'short',
        requirePasswordChange: 'yes',
        reason: 'x'.repeat(301),
        extraField: 'forbidden',
      });
      const errors = await validate(invalidDto, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      const props = errors.map((e) => e.property);
      expect(props).toEqual(
        expect.arrayContaining(['newPassword', 'requirePasswordChange', 'reason', 'extraField']),
      );

      const validDto = plainToInstance(AdminResetPasswordDto, {
        newPassword: 'ValidPassword123',
        requirePasswordChange: false,
        reason: 'Support ticket #42',
      });
      expect(await validate(validDto)).toEqual([]);
    });

    it('configures POST :id/reset-password with Admin role, HTTP 200, Cache-Control: no-store and delegates to service', async () => {
      const handler = UsersController.prototype.resetUserPassword;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(HttpStatus.OK);
      expect(Reflect.getMetadata(HEADERS_METADATA, handler)).toEqual([
        { name: 'Cache-Control', value: 'no-store' },
      ]);

      const mockUsersService = {
        adminResetUserPassword: jest.fn().mockResolvedValue({
          userId: '507f1f77bcf86cd799439021',
          email: 'student@example.com',
          temporaryPassword: 'IELTS-ABCDEF',
          mustChangePassword: true,
          revokedAllSessions: true,
        }),
      };
      const controller = new UsersController(mockUsersService as any);
      const actor = { _id: new Types.ObjectId() } as any;
      const dto: AdminResetPasswordDto = { requirePasswordChange: true };

      const response = await controller.resetUserPassword('507f1f77bcf86cd799439021', dto, actor);
      expect(mockUsersService.adminResetUserPassword).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439021',
        dto,
        actor,
      );
      expect(response.temporaryPassword).toBe('IELTS-ABCDEF');
    });

    it('enforces @MaxLength(128) on CreateUserDto.password, @IsEnum(UserRole, { each: true }) on roles, clamps findAll pagination, uses 19MB Argon2id, and sanitizes UsersController.update / updateStatus', async () => {
      const badCreate = plainToInstance(CreateUserDto, {
        fullName: 'Test Student',
        email: 'student@example.com',
        password: 'x'.repeat(129),
        roles: ['SUPER_HACKER'],
      });
      const createErrs = (await validate(badCreate)).map((e) => e.property);
      expect(createErrs).toEqual(expect.arrayContaining(['password', 'roles']));

      const badUpdate = plainToInstance(UpdateUserDto, {
        roles: ['INVALID_ROLE'],
      });
      expect((await validate(badUpdate)).map((e) => e.property)).toContain('roles');

      // Clamp page >= 1 and 1 <= limit <= 100 in findAll
      const limitSpy = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([mockUser]) }),
      });
      const skipSpy = jest.fn().mockReturnValue({ limit: limitSpy });
      userModel.find.mockReturnValue({
        select: jest.fn().mockReturnValue({ skip: skipSpy }),
      });

      const clamped = await service.findAll(-5, 9999);
      expect(skipSpy).toHaveBeenCalledWith(0);
      expect(limitSpy).toHaveBeenCalledWith(100);
      expect(clamped.page).toBe(1);
      expect(clamped.limit).toBe(100);

      // 19MB Argon2id in UsersService.create
      let capturedDoc: any;
      userModel.mockImplementationOnce((doc: any) => {
        capturedDoc = doc;
        return { ...doc, _id: new Types.ObjectId(), save: jest.fn().mockResolvedValue({ ...doc, _id: new Types.ObjectId() }) };
      });
      await service.create({
        fullName: 'Bounded Student',
        email: 'bounded@example.com',
        password: 'ValidPassword123!',
        role: UserRole.STUDENT,
      });
      expect(capturedDoc.passwordHash).toContain('$argon2id$v=19$m=19456,t=2,p=1$');

      // runValidators: true on update & updateStatus + controller sanitization
      const rawDocWithSecret: any = {
        _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
        fullName: 'Updated Admin View',
        email: 'u@example.com',
        role: UserRole.STUDENT,
        status: UserStatus.INACTIVE,
        mustChangePassword: true,
        passwordHash: 'should-never-leak',
        toObject() {
          return {
            _id: this._id,
            fullName: this.fullName,
            email: this.email,
            role: this.role,
            status: this.status,
            mustChangePassword: this.mustChangePassword,
            passwordHash: this.passwordHash,
          };
        },
      };
      userModel.findByIdAndUpdate.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(rawDocWithSecret),
        }),
      });

      const controller = new UsersController(service);
      const updatedRes: any = await controller.update('507f1f77bcf86cd799439011', {
        fullName: 'Updated Admin View',
      });
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439011',
        { $set: { fullName: 'Updated Admin View' } },
        { new: true, runValidators: true },
      );
      expect(updatedRes.passwordHash).toBeUndefined();
      expect(updatedRes.id).toBe('507f1f77bcf86cd799439011');
      expect(updatedRes.mustChangePassword).toBe(true);

      const statusRes: any = await controller.updateStatus('507f1f77bcf86cd799439011', {
        status: UserStatus.INACTIVE,
      });
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        '507f1f77bcf86cd799439011',
        { $set: { status: UserStatus.INACTIVE }, $inc: { tokenVersion: 1 } },
        { new: true, runValidators: true },
      );
      expect(statusRes.passwordHash).toBeUndefined();
      expect(statusRes.id).toBe('507f1f77bcf86cd799439011');
      expect(statusRes.mustChangePassword).toBe(true);
    });

    it('includes totalPages = Math.ceil(total / limit) in findAll and listActiveTeachers', async () => {
      userModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([mockUser]),
              }),
            }),
          }),
        }),
      });
      userModel.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(45),
      });

      const pageRes: any = await service.findAll(1, 20);
      expect(pageRes.total).toBe(45);
      expect(pageRes.limit).toBe(20);
      expect(pageRes.totalPages).toBe(3);

      userModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([
                {
                  ...mockUser,
                  _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
                  role: UserRole.TEACHER,
                  toObject() {
                    return {
                      _id: this._id,
                      fullName: 'Teacher 1',
                      email: 't1@example.com',
                      role: UserRole.TEACHER,
                    };
                  },
                },
              ]),
            }),
          }),
        }),
      });

      const teachersRes: any = await service.listActiveTeachers();
      expect(teachersRes.totalPages).toBe(1);
    });

    it('persists multi-role arrays in update/sanitize and blocks Admin self-demotion or self-suspension', async () => {
      const targetId = '507f1f77bcf86cd799439011';
      const multiRoleDoc = {
        ...mockUser,
        _id: new Types.ObjectId(targetId),
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.ADMIN],
        toObject() {
          return {
            _id: this._id,
            fullName: 'Dual Role User',
            email: 'dual@example.com',
            role: UserRole.TEACHER,
            roles: [UserRole.TEACHER, UserRole.ADMIN],
            status: UserStatus.ACTIVE,
          };
        },
      };
      userModel.findByIdAndUpdate.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(multiRoleDoc),
        }),
      });

      const updated = await service.update(targetId, {
        roles: [UserRole.TEACHER, UserRole.ADMIN],
      });
      expect(userModel.findByIdAndUpdate).toHaveBeenCalledWith(
        targetId,
        expect.objectContaining({
          $set: expect.objectContaining({
            role: UserRole.TEACHER,
            roles: [UserRole.TEACHER, UserRole.ADMIN],
          }),
        }),
        { new: true, runValidators: true },
      );
      const sanitized: any = service.sanitize(updated);
      expect(sanitized.roles).toEqual([UserRole.TEACHER, UserRole.ADMIN]);

      const selfAdmin: any = {
        _id: new Types.ObjectId(targetId),
        role: UserRole.ADMIN,
        roles: [UserRole.ADMIN],
      };

      await expect(
        service.updateStatus(targetId, { status: UserStatus.SUSPENDED }, selfAdmin),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.update(targetId, { roles: [UserRole.TEACHER] }, selfAdmin),
      ).rejects.toThrow(BadRequestException);
    });

    it('matches secondary roles in findAll/listActiveTeachers and preserves full roles[] in listActiveTeachers', async () => {
      const dualAdminTeacher = {
        ...mockUser,
        _id: new Types.ObjectId('507f1f77bcf86cd799439022'),
        role: UserRole.ADMIN,
        roles: [UserRole.ADMIN, UserRole.TEACHER],
        mustChangePassword: false,
        toObject() {
          return {
            _id: this._id,
            fullName: 'Admin & Teacher',
            email: 'adminteacher@example.com',
            role: UserRole.ADMIN,
            roles: [UserRole.ADMIN, UserRole.TEACHER],
            status: UserStatus.ACTIVE,
          };
        },
      };

      userModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([dualAdminTeacher]),
              }),
            }),
          }),
        }),
      });
      userModel.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(1),
      });

      const found = await service.findAll(1, 20, UserRole.TEACHER, UserStatus.ACTIVE, 'Admin');
      expect(userModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: UserStatus.ACTIVE,
          $and: expect.arrayContaining([
            { $or: [{ role: UserRole.TEACHER }, { roles: UserRole.TEACHER }] },
          ]),
        }),
      );
      expect((found.items[0] as any).roles).toEqual([UserRole.ADMIN, UserRole.TEACHER]);

      userModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            sort: jest.fn().mockReturnValue({
              exec: jest.fn().mockResolvedValue([dualAdminTeacher]),
            }),
          }),
        }),
      });

      const teachers = await service.listActiveTeachers('Admin');
      expect((teachers.items[0] as any).roles).toEqual([UserRole.ADMIN, UserRole.TEACHER]);
    });

    it('enforces multi-role RBAC in UsersController.findAll, findOne, and adminResetStudentPassword (AUTH-01 & F-11)', async () => {
      const findAllSpy = jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        totalPages: 0,
      });
      const targetTeacherDoc: any = {
        _id: new Types.ObjectId('507f1f77bcf86cd799439055'),
        fullName: 'Target Teacher',
        email: 'target-teacher@example.com',
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER],
        status: UserStatus.ACTIVE,
        toObject() {
          return { ...this };
        },
      };
      const controller = new UsersController({
        findAll: findAllSpy,
        findById: jest.fn().mockResolvedValue(targetTeacherDoc),
        sanitize: (u: any) => service.sanitize(u),
      } as any);

      // F-11: dual-role { role: 'teacher', roles: ['teacher', 'admin'] } must NOT be forced to STUDENT
      const dualTeacherAdmin: any = {
        _id: new Types.ObjectId('507f1f77bcf86cd799439088'),
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.ADMIN],
      };
      await controller.findAll(dualTeacherAdmin, 1, 20, UserRole.TEACHER);
      expect(findAllSpy).toHaveBeenLastCalledWith(
        1,
        20,
        UserRole.TEACHER,
        undefined,
        undefined,
        dualTeacherAdmin,
      );
      await expect(
        controller.findOne('507f1f77bcf86cd799439055', dualTeacherAdmin),
      ).resolves.toBeDefined();

      // AUTH-01: dual-role { role: 'student', roles: ['student', 'teacher'] } MUST be forced to STUDENT
      const dualStudentTeacher: any = {
        _id: new Types.ObjectId('507f1f77bcf86cd799439077'),
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT, UserRole.TEACHER],
      };
      await controller.findAll(dualStudentTeacher, 1, 20, UserRole.ADMIN);
      expect(findAllSpy).toHaveBeenLastCalledWith(
        1,
        20,
        UserRole.STUDENT,
        undefined,
        undefined,
        dualStudentTeacher,
      );
      await expect(
        controller.findOne('507f1f77bcf86cd799439055', dualStudentTeacher),
      ).rejects.toThrow(ForbiddenException);

      // AUTH-01: adminResetUserPassword rejects dual-role student+admin (admin target forbidden)
      userModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          _id: new Types.ObjectId('507f1f77bcf86cd799439066'),
          email: 'dual-admin@example.com',
          role: UserRole.STUDENT,
          roles: [UserRole.STUDENT, UserRole.ADMIN],
          save: jest.fn(),
        }),
      });
      await expect(
        service.adminResetUserPassword('507f1f77bcf86cd799439066', {}),
      ).rejects.toThrow(ForbiddenException);
    });

    it('increments tokenVersion, revokes sessions, logs audit, and upserts missing role profiles on update/updateStatus (AUTH-04)', async () => {
      const targetId = '507f1f77bcf86cd799439031';
      const existingStudent: any = {
        _id: new Types.ObjectId(targetId),
        fullName: 'Promoted User',
        email: 'promoted@example.com',
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT],
        status: UserStatus.ACTIVE,
        tokenVersion: 1,
      };
      const updatedDual: any = {
        ...existingStudent,
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.STUDENT],
        tokenVersion: 2,
        toObject() {
          return { ...this };
        },
      };
      const localUserModel: any = {
        findById: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(existingStudent),
          }),
          exec: jest.fn().mockResolvedValue(existingStudent),
        }),
        findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
        findByIdAndUpdate: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(updatedDual),
          }),
        }),
      };
      const studentUpsertSpy = jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({}) });
      const teacherUpsertSpy = jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({}) });
      const revokeSpy = jest.fn().mockResolvedValue(undefined);
      const auditSpy = jest.fn().mockResolvedValue({});

      const mod = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: localUserModel },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: { updateOne: studentUpsertSpy },
          },
          {
            provide: getModelToken(TeacherProfile.name),
            useValue: { updateOne: teacherUpsertSpy },
          },
          { provide: AuthService, useValue: { revokeAllUserSessions: revokeSpy } },
          { provide: AuditService, useValue: { log: auditSpy } },
        ],
      }).compile();
      const lifecycleService = mod.get<UsersService>(UsersService);

      await lifecycleService.update(targetId, {
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.STUDENT],
      });

      expect(localUserModel.findByIdAndUpdate).toHaveBeenCalledWith(
        targetId,
        expect.objectContaining({
          $inc: { tokenVersion: 1 },
        }),
        { new: true, runValidators: true },
      );
      expect(teacherUpsertSpy).toHaveBeenCalledWith(
        { userId: existingStudent._id },
        { $setOnInsert: { userId: existingStudent._id } },
        { upsert: true },
      );
      expect(studentUpsertSpy).toHaveBeenCalledWith(
        { userId: existingStudent._id },
        { $setOnInsert: { userId: existingStudent._id } },
        { upsert: true },
      );
      expect(revokeSpy).toHaveBeenCalledWith(targetId);
      expect(auditSpy).toHaveBeenCalled();

      revokeSpy.mockClear();
      auditSpy.mockClear();
      await lifecycleService.updateStatus(targetId, { status: UserStatus.SUSPENDED });
      expect(revokeSpy).toHaveBeenCalledWith(targetId);
      expect(auditSpy).toHaveBeenCalled();
    });

    it('enforces password complexity on CreateUserDto and AdminResetPasswordDto and redacts phone for non-enrolled students queried by TEACHER (MAIL-01)', async () => {
      const { plainToInstance } = await import('class-transformer');
      const { validate } = await import('class-validator');
      const { CreateUserDto } = await import('./dto/create-user.dto');
      const { AdminResetPasswordDto } = await import('./dto/admin-reset-password.dto');
      const { Course } = await import('src/database/schemas/course.schema');
      const { Enrollment } = await import('src/database/schemas/enrollment.schema');
      const { EnrollmentStatus } = await import('src/database/schemas/enums');

      const weakCreate = plainToInstance(CreateUserDto, {
        fullName: 'Weak Pass User',
        email: 'weak@example.com',
        password: 'alllowercase123',
      });
      expect((await validate(weakCreate)).map((e) => e.property)).toContain('password');

      const strongCreate = plainToInstance(CreateUserDto, {
        fullName: 'Strong Pass User',
        email: 'strong@example.com',
        password: 'ValidPassword123',
      });
      expect(await validate(strongCreate)).toHaveLength(0);

      const weakReset = plainToInstance(AdminResetPasswordDto, {
        newPassword: 'NODIGITS_UPPERONLY',
      });
      expect((await validate(weakReset)).map((e) => e.property)).toContain('newPassword');

      // Teacher phone redaction for students not actively enrolled in teacher's courses
      const teacherId = new Types.ObjectId();
      const enrolledStudentId = new Types.ObjectId();
      const strangerStudentId = new Types.ObjectId();
      const teacherCourseId = new Types.ObjectId();

      const enrolledDoc: any = {
        _id: enrolledStudentId,
        fullName: 'Enrolled Student',
        email: 'enrolled@example.com',
        phone: '+84911111111',
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT],
        status: UserStatus.ACTIVE,
        toObject() {
          return { ...this };
        },
      };
      const strangerDoc: any = {
        _id: strangerStudentId,
        fullName: 'Stranger Student',
        email: 'stranger@example.com',
        phone: '+84922222222',
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT],
        status: UserStatus.ACTIVE,
        toObject() {
          return { ...this };
        },
      };

      const localUserModel: any = {
        find: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            skip: jest.fn().mockReturnValue({
              limit: jest.fn().mockReturnValue({
                sort: jest.fn().mockReturnValue({
                  exec: jest.fn().mockResolvedValue([enrolledDoc, strangerDoc]),
                }),
              }),
            }),
          }),
        }),
        countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(2) }),
        findById: jest.fn().mockImplementation((id: string) => ({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(
              id === enrolledStudentId.toHexString() ? enrolledDoc : strangerDoc,
            ),
          }),
        })),
      };

      const mod = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: localUserModel },
          { provide: getModelToken(StudentProfile.name), useValue: {} },
          { provide: getModelToken(TeacherProfile.name), useValue: {} },
          {
            provide: getModelToken(Course.name),
            useValue: {
              find: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  exec: jest.fn().mockResolvedValue([{ _id: teacherCourseId }]),
                }),
                exec: jest.fn().mockResolvedValue([{ _id: teacherCourseId }]),
              }),
            },
          },
          {
            provide: getModelToken(Enrollment.name),
            useValue: {
              find: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                  exec: jest
                    .fn()
                    .mockResolvedValue([
                      { studentId: enrolledStudentId, status: EnrollmentStatus.ACTIVE },
                    ]),
                }),
                exec: jest
                  .fn()
                  .mockResolvedValue([
                    { studentId: enrolledStudentId, status: EnrollmentStatus.ACTIVE },
                  ]),
              }),
            },
          },
        ],
      }).compile();

      const scopedUsersService = mod.get<UsersService>(UsersService);
      const scopedController = new UsersController(scopedUsersService);
      const teacherActor: any = {
        _id: teacherId,
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER],
      };

      const listRes: any = await scopedController.findAll(teacherActor, 1, 20);
      const enrolledItem = listRes.items.find((u: any) => u.id === enrolledStudentId.toHexString());
      const strangerItem = listRes.items.find((u: any) => u.id === strangerStudentId.toHexString());
      expect(enrolledItem.phone).toBe('+84911111111');
      expect(strangerItem.phone).toBeUndefined();

      const oneStranger: any = await scopedController.findOne(
        strangerStudentId.toHexString(),
        teacherActor,
      );
      expect(oneStranger.phone).toBeUndefined();
    });
  });

  describe('entryBand & getTeacherStudentRoster', () => {
    it('validates entryBand 0..9 in 0.5 steps on UpdateUserDto and persists entryBand onto StudentProfile without writing to User doc', async () => {
      const badBand = plainToInstance(UpdateUserDto, { entryBand: 5.3 } as any);
      expect((await validate(badBand)).map((e) => e.property)).toContain('entryBand');

      const outOfRange = plainToInstance(UpdateUserDto, { entryBand: 9.5 } as any);
      expect((await validate(outOfRange)).map((e) => e.property)).toContain('entryBand');

      const goodBand = plainToInstance(UpdateUserDto, { entryBand: 5.5 } as any);
      expect(await validate(goodBand)).toEqual([]);

      const targetId = '507f1f77bcf86cd799439011';
      const studentUpsertSpy = jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({}) });
      const localUserModel: any = {
        findByIdAndUpdate: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(mockUser),
          }),
        }),
      };

      const mod = await Test.createTestingModule({
        providers: [
          UsersService,
          { provide: getModelToken(User.name), useValue: localUserModel },
          {
            provide: getModelToken(StudentProfile.name),
            useValue: { updateOne: studentUpsertSpy },
          },
          { provide: getModelToken(TeacherProfile.name), useValue: {} },
        ],
      }).compile();
      const entryBandService = mod.get<UsersService>(UsersService);

      await entryBandService.update(targetId, { entryBand: 5.5 } as any);
      const userUpdateArg = localUserModel.findByIdAndUpdate.mock.calls[0][1];
      expect(userUpdateArg.$set.entryBand).toBeUndefined();
      expect(studentUpsertSpy).toHaveBeenCalledWith(
        { userId: new Types.ObjectId(targetId) },
        {
          $set: { entryBand: 5.5 },
          $setOnInsert: { userId: new Types.ObjectId(targetId) },
        },
        { upsert: true },
      );

      await expect(
        entryBandService.update(targetId, { entryBand: 5.3 } as any),
      ).rejects.toThrow(BadRequestException);

      await entryBandService.update(targetId, { entryBand: null } as any);
      expect(studentUpsertSpy).toHaveBeenLastCalledWith(
        { userId: new Types.ObjectId(targetId) },
        { $unset: { entryBand: '' } },
        { upsert: false },
      );

      // Non-student user should NOT get a phantom StudentProfile upserted when numeric entryBand is sent
      studentUpsertSpy.mockClear();
      localUserModel.findByIdAndUpdate.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...mockUser,
            role: UserRole.TEACHER,
            roles: [UserRole.TEACHER],
          }),
        }),
      });
      await entryBandService.update(targetId, { entryBand: 6.5 } as any);
      expect(studentUpsertSpy).not.toHaveBeenCalled();
    });

    it('returns 7-column TeacherStudentRosterItem metrics scoped to teacher courses', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-19T08:00:00.000Z'));
      try {
        const { Course } = await import('src/database/schemas/course.schema');
        const { Enrollment } = await import('src/database/schemas/enrollment.schema');
        const { StudentStudyDaily } = await import('src/database/schemas/student-study-daily.schema');
        const { Lesson } = await import('src/database/schemas/lesson.schema');
        const { ExtensionRequest } = await import('src/database/schemas/extension-request.schema');
        const { PenaltyTransaction } = await import('src/database/schemas/penalty-transaction.schema');
        const { StudentAssignment } = await import('src/database/schemas/student-assignment.schema');
        const { Assignment } = await import('src/database/schemas/assignment.schema');
        const { CourseStatus, EnrollmentStatus, LessonStatus, StudentAssignmentStatus } =
          await import('src/database/schemas/enums');

        const teacherId = new Types.ObjectId();
        const studentId = new Types.ObjectId();
        const courseId = new Types.ObjectId();
        const asg1 = new Types.ObjectId();
        const asg2 = new Types.ObjectId();

        const queryChain = (val: any) => {
          const q: any = {
            select: jest.fn().mockImplementation(() => q),
            lean: jest.fn().mockImplementation(() => q),
            sort: jest.fn().mockImplementation(() => q),
            exec: jest.fn().mockResolvedValue(val),
          };
          return q;
        };

        const courseFindSpy = jest.fn().mockReturnValue(
          queryChain([{ _id: courseId, code: 'IELTS-65', title: 'IELTS 6.5', teacherId }]),
        );

        const mod = await Test.createTestingModule({
          providers: [
            UsersService,
            {
              provide: getModelToken(User.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    {
                      _id: studentId,
                      fullName: 'Le Minh C',
                      email: 'c@test.com',
                      phone: '+84900111222',
                      status: UserStatus.ACTIVE,
                      role: UserRole.STUDENT,
                      roles: [UserRole.STUDENT],
                      toObject() {
                        return { ...this };
                      },
                    },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(StudentProfile.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { userId: studentId, entryBand: 5.0, currentBand: 6.0, targetBand: 7.0 },
                  ]),
                ),
              },
            },
            { provide: getModelToken(TeacherProfile.name), useValue: {} },
            {
              provide: getModelToken(Course.name),
              useValue: {
                find: courseFindSpy,
              },
            },
            {
              provide: getModelToken(Enrollment.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([{ courseId, studentId, status: EnrollmentStatus.ACTIVE }]),
                ),
              },
            },
            {
              provide: getModelToken(StudentStudyDaily.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { studentId, dateVn: '2026-12-17', studySeconds: 600 },
                    { studentId, dateVn: '2026-12-18', studySeconds: 900 },
                    { studentId, dateVn: '2026-12-19', studySeconds: 1200 },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(Lesson.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { courseId, status: LessonStatus.COMPLETED, deletedAt: null, absentStudentIds: [studentId] },
                    { courseId, status: LessonStatus.COMPLETED, deletedAt: null, absentStudentIds: [studentId] },
                    { courseId, status: LessonStatus.CANCELLED, deletedAt: null, absentStudentIds: [studentId] },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(Assignment.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { _id: asg1, courseId, assignedDate: '2026-12-10', status: 'published' },
                    { _id: asg2, courseId, assignedDate: '2026-12-15', status: 'published' },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(StudentAssignment.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { assignmentId: asg1, studentId, status: StudentAssignmentStatus.PASSED, isTargetAchieved: true },
                    { assignmentId: asg2, studentId, status: StudentAssignmentStatus.SUBMITTED, isTargetAchieved: false },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(PenaltyTransaction.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { studentId, deltaPoints: 2, isReversed: false },
                    { studentId, deltaPoints: 1, isReversed: true },
                  ]),
                ),
              },
            },
            {
              provide: getModelToken(ExtensionRequest.name),
              useValue: {
                find: jest.fn().mockReturnValue(
                  queryChain([
                    { studentId, status: 'pending' },
                    { studentId, status: 'approved' },
                  ]),
                ),
              },
            },
          ],
        }).compile();

        const rosterService = mod.get<UsersService>(UsersService);
        const teacherActor: any = {
          _id: teacherId,
          role: UserRole.TEACHER,
          roles: [UserRole.TEACHER],
        };

        const res = await (rosterService as any).getTeacherStudentRoster(teacherActor, {});
        expect(courseFindSpy).toHaveBeenCalledWith({
          teacherId,
          status: { $ne: CourseStatus.ARCHIVED },
        });
        expect(res.items).toHaveLength(1);
        expect(res.items[0]).toMatchObject({
          studentId: studentId.toHexString(),
          fullName: 'Le Minh C',
          email: 'c@test.com',
          currentStreakDays: 3,
          entryBand: 5.0,
          currentBand: 6.0,
          targetBand: 7.0,
          monthPassedAssignments: 1,
          monthTotalAssignments: 2,
          courseAbsencesCount: 2,
          monthActivePenalties: 2,
          monthExtensionsUsed: 2,
          monthExtensionsLimit: 3,
        });
      } finally {
        jest.useRealTimers();
      }
    });
  });
});

