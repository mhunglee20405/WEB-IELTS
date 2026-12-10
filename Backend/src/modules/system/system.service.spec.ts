import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { ConflictException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SystemService } from './system.service';
import { BootstrapAdminDto } from './dto/bootstrap-admin.dto';
import { User } from 'src/database/schemas/user.schema';
import { UserRole, UserStatus } from 'src/database/schemas/enums';
import { createVnDailyAssignmentBounds } from 'src/common/utils/timezone.util';

describe('SystemService', () => {
  let service: SystemService;
  let mockUserModel: any;
  let mockConfigService: any;

  beforeEach(async () => {
    const mockConstructor: any = jest.fn().mockImplementation((dto) => ({
      _id: { toString: () => '507f1f77bcf86cd799439011' },
      ...dto,
      save: jest.fn().mockResolvedValue({
        _id: '507f1f77bcf86cd799439011',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        ...dto,
      }),
    }));

    mockConstructor.countDocuments = jest.fn();
    mockConstructor.findOne = jest.fn();
    mockConstructor.db = {
      startSession: jest.fn().mockRejectedValue(new Error('No replica set in mock')),
    };

    mockUserModel = mockConstructor;

    mockConfigService = {
      get: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SystemService,
        {
          provide: getModelToken(User.name),
          useValue: mockUserModel,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<SystemService>(SystemService);
  });

  describe('getSetupStatus', () => {
    it('returns isInitialized: false when 0 admins exist', async () => {
      mockUserModel.countDocuments
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(0) }) // admin count
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(0) }); // total users

      const status = await service.getSetupStatus();
      expect(status.isInitialized).toBe(false);
      expect(status.adminCount).toBe(0);
      expect(status.totalUsers).toBe(0);
      expect(status.requiresSetupToken).toBe(true);
    });

    it('returns isInitialized: true when at least 1 admin exists', async () => {
      mockUserModel.countDocuments
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(1) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(5) });

      const status = await service.getSetupStatus();
      expect(status.isInitialized).toBe(true);
      expect(status.adminCount).toBe(1);
      expect(status.totalUsers).toBe(5);
    });
  });

  describe('bootstrapAdmin', () => {
    it('successfully bootstraps initial admin with valid setup token', async () => {
      mockConfigService.get.mockReturnValue('SETUP_SECRET_123');
      mockUserModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      mockUserModel.findOne
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) }) // no existing admin
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) }); // email not taken

      const result = await service.bootstrapAdmin({
        email: 'Admin@Customer.com ',
        fullName: '  Initial Admin  ',
        password: 'SecurePass@2026!',
        setupToken: 'SETUP_SECRET_123',
      });

      expect(result.success).toBe(true);
      expect(result.user.email).toBe('admin@customer.com');
      expect(result.user.role).toBe(UserRole.ADMIN);
    });

    it('throws UnauthorizedException if setup token is missing or invalid', async () => {
      mockConfigService.get.mockReturnValue('SETUP_SECRET_123');
      mockUserModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });

      await expect(
        service.bootstrapAdmin({
          email: 'admin@customer.com',
          fullName: 'Admin',
          password: 'SecurePass@2026!',
          setupToken: 'WRONG_TOKEN',
        }),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        service.bootstrapAdmin({
          email: 'admin@customer.com',
          fullName: 'Admin',
          password: 'SecurePass@2026!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws ConflictException if an administrator already exists', async () => {
      mockConfigService.get.mockReturnValue('SETUP_SECRET_123');
      mockUserModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(1) });

      await expect(
        service.bootstrapAdmin({
          email: 'admin2@customer.com',
          fullName: 'Second Admin',
          password: 'SecurePass@2026!',
          setupToken: 'SETUP_SECRET_123',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('throws ConflictException if email is already taken by another user', async () => {
      mockConfigService.get.mockReturnValue('SETUP_SECRET_123');
      mockUserModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      mockUserModel.findOne
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) }) // no admin
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue({ _id: 'some-user-id', email: 'admin@customer.com' }) }); // email exists

      await expect(
        service.bootstrapAdmin({
          email: 'admin@customer.com',
          fullName: 'Admin',
          password: 'SecurePass@2026!',
          setupToken: 'SETUP_SECRET_123',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Academic Policy Settings (getAcademicSettings & updateAcademicSettings)', () => {
    it('returns default 4 core academic settings and updates runtime bounds immediately on updateAcademicSettings', async () => {
      const defaults = await (service as any).getAcademicSettings();
      expect(defaults).toMatchObject({
        timezone: 'Asia/Ho_Chi_Minh',
        dailyOpenTimeHm: '06:00',
        dailyWindowHours: 24,
        passScorePercent: 70,
        maxExtensionsPerMonth: 3,
        overduePenaltyPoints: 1,
        oneOnOneMaxStudents: 1,
      });

      const updated = await (service as any).updateAcademicSettings({
        dailyOpenTimeHm: '08:00',
        dailyWindowHours: 12,
        passScorePercent: 80,
        maxExtensionsPerMonth: 5,
        overduePenaltyPoints: 2,
      });

      expect(updated).toMatchObject({
        dailyOpenTimeHm: '08:00',
        dailyWindowHours: 12,
        passScorePercent: 80,
        maxExtensionsPerMonth: 5,
        overduePenaltyPoints: 2,
      });

      const bounds = createVnDailyAssignmentBounds('2026-12-10');
      // 08:00 +07:00 = 01:00 UTC; +12h = 13:00 UTC
      expect(bounds.openAt.toISOString()).toBe('2026-12-10T01:00:00.000Z');
      expect(bounds.deadlineAt.toISOString()).toBe('2026-12-10T13:00:00.000Z');

      // Reset back to defaults so subsequent tests stay deterministic
      await (service as any).updateAcademicSettings({
        dailyOpenTimeHm: '06:00',
        dailyWindowHours: 24,
        passScorePercent: 70,
        maxExtensionsPerMonth: 3,
        overduePenaltyPoints: 1,
      });
    });

    it('rejects out-of-range academic setting values with BadRequestException', async () => {
      await expect(
        (service as any).updateAcademicSettings({ passScorePercent: 120 }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        (service as any).updateAcademicSettings({ dailyOpenTimeHm: '25:99' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('BootstrapAdminDto & 19MB Argon2id', () => {
    it('allows punctuation symbols (. + = ~ ( )) up to 128 chars in BootstrapAdminDto and rejects >128 chars', async () => {
      for (const pw of ['AdminPass2026.', 'AdminPass2026+~=(ok)', 'A1.' + 'b'.repeat(90)]) {
        const valid = plainToInstance(BootstrapAdminDto, {
          fullName: 'System Admin',
          email: 'admin@example.com',
          password: pw,
        });
        expect(await validate(valid)).toEqual([]);
      }

      const tooLong = plainToInstance(BootstrapAdminDto, {
        fullName: 'System Admin',
        email: 'admin@example.com',
        password: 'A1.' + 'b'.repeat(126),
      });
      expect((await validate(tooLong)).map((e) => e.property)).toContain('password');
    });

    it('hashes initial admin password with bounded 19MB Argon2id (m=19456,t=2,p=1)', async () => {
      mockConfigService.get.mockReturnValue('SETUP_SECRET_123');
      mockUserModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      mockUserModel.findOne
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(null) });

      await service.bootstrapAdmin({
        email: 'admin@customer.com',
        fullName: 'Initial Admin',
        password: 'AdminPass2026.(ok)',
        setupToken: 'SETUP_SECRET_123',
      });

      const createdPayload = mockUserModel.mock.calls[0][0];
      expect(createdPayload.passwordHash).toContain('$argon2id$v=19$m=19456,t=2,p=1$');
      expect(createdPayload.roles).toEqual([UserRole.ADMIN]);
    });

    it('queries $or on role and roles for admin existence checks so dual-role teacher+admin blocks re-bootstrap (F-11)', async () => {
      mockUserModel.countDocuments
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(1) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(2) });

      const status = await service.getSetupStatus();
      expect(status.isInitialized).toBe(true);
      expect(mockUserModel.countDocuments).toHaveBeenNthCalledWith(1, {
        $or: [{ role: UserRole.ADMIN }, { roles: UserRole.ADMIN }],
      });
    });
  });
});
