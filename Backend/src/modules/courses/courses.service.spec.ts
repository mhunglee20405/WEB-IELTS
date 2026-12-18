import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken, getConnectionToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
  ValidationPipe,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { CoursesService } from './courses.service';
import { CreateCourseDto } from './dto/create-course.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { Course } from 'src/database/schemas/course.schema';
import { Enrollment } from 'src/database/schemas/enrollment.schema';
import { User, UserDocument } from 'src/database/schemas/user.schema';
import { Assignment } from 'src/database/schemas/assignment.schema';
import { Lesson } from 'src/database/schemas/lesson.schema';
import {
  CourseStatus,
  CourseType,
  EnrollmentStatus,
  UserRole,
  UserStatus,
} from 'src/database/schemas/enums';

describe('CoursesService', () => {
  let service: CoursesService;
  let courseModel: any;
  let enrollmentModel: any;
  let userModel: any;
  let assignmentModel: any;
  let lessonModel: any;

  const adminId = new Types.ObjectId();
  const teacherAId = new Types.ObjectId();
  const teacherBId = new Types.ObjectId();
  const studentId = new Types.ObjectId();
  const courseId = new Types.ObjectId();

  const adminActor = {
    _id: adminId,
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherAActor = {
    _id: teacherAId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const teacherBActor = {
    _id: teacherBId,
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const studentActor = {
    _id: studentId,
    role: UserRole.STUDENT,
    status: UserStatus.ACTIVE,
  } as unknown as UserDocument;

  const sampleCourse = {
    _id: courseId,
    code: 'IELTS-01',
    title: 'IELTS Foundation',
    startBand: 5.0,
    targetBand: 6.5,
    type: CourseType.GROUP,
    teacherId: teacherAId,
    status: CourseStatus.ACTIVE,
    createdBy: adminId,
  };

  beforeEach(async () => {
    const courseModelFactory: any = jest.fn().mockImplementation((data) => ({
      ...data,
      _id: courseId,
      save: jest.fn().mockResolvedValue({ ...data, _id: courseId }),
    }));
    Object.assign(courseModelFactory, {
      findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      findById: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(sampleCourse) }),
        exec: jest.fn().mockResolvedValue(sampleCourse),
      }),
      find: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([sampleCourse]),
              }),
            }),
          }),
        }),
      }),
      countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(1) }),
      findOneAndUpdate: jest.fn(),
      findByIdAndUpdate: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(sampleCourse) }),
      }),
      deleteOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ deletedCount: 1 }) }),
    });

    const mockEnrollmentModel = {
      find: jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }) }),
      findOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
      countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
      updateMany: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }) }),
    };

    const mockUserModel = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: teacherAId, role: UserRole.TEACHER }),
      }),
    };

    const mockAssignmentModel = {
      countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
    };

    const mockLessonModel = {
      countDocuments: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(0) }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CoursesService,
        { provide: getModelToken(Course.name), useValue: courseModelFactory },
        { provide: getModelToken(Enrollment.name), useValue: mockEnrollmentModel },
        { provide: getModelToken(User.name), useValue: mockUserModel },
        { provide: getModelToken(Assignment.name), useValue: mockAssignmentModel },
        { provide: getModelToken(Lesson.name), useValue: mockLessonModel },
      ],
    }).compile();

    service = module.get<CoursesService>(CoursesService);
    courseModel = module.get(getModelToken(Course.name));
    enrollmentModel = module.get(getModelToken(Enrollment.name));
    userModel = module.get(getModelToken(User.name));
    assignmentModel = module.get(getModelToken(Assignment.name));
    lessonModel = module.get(getModelToken(Lesson.name));
  });

  describe('create', () => {
    it('should create course with valid 0.5-increment IELTS bands', async () => {
      const result = await service.create(
        {
          code: 'ielts-01',
          title: 'IELTS Foundation',
          startBand: 5.5,
          targetBand: 7.0,
          type: CourseType.GROUP,
          teacherId: teacherAId.toHexString(),
        },
        adminId.toHexString(),
      );
      expect(result.code).toBe('IELTS-01');
    });

    it('should reject invalid band increment (e.g. 5.3)', async () => {
      await expect(
        service.create(
          {
            code: 'IELTS-02',
            title: 'Bad Band',
            startBand: 5.3,
            targetBand: 7.0,
            type: CourseType.GROUP,
            teacherId: teacherAId.toHexString(),
          },
          adminId.toHexString(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject out-of-range band (> 9 or < 0)', async () => {
      await expect(
        service.create(
          {
            code: 'IELTS-02',
            title: 'Bad Band',
            startBand: 5.0,
            targetBand: 9.5,
            type: CourseType.GROUP,
            teacherId: teacherAId.toHexString(),
          },
          adminId.toHexString(),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject duplicate course code', async () => {
      courseModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(sampleCourse) });
      await expect(
        service.create(
          {
            code: 'IELTS-01',
            title: 'Dup',
            startBand: 5.0,
            targetBand: 6.5,
            type: CourseType.GROUP,
            teacherId: teacherAId.toHexString(),
          },
          adminId.toHexString(),
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('should reject non-existent or non-teacher teacherId', async () => {
      userModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
      await expect(
        service.create(
          {
            code: 'IELTS-03',
            title: 'No Teacher',
            startBand: 5.0,
            targetBand: 6.5,
            type: CourseType.GROUP,
            teacherId: teacherAId.toHexString(),
          },
          adminId.toHexString(),
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('should set status to ACTIVE when startDate is today or in the past', async () => {
      const todayStr = new Date().toISOString().slice(0, 10);
      const result = await service.create(
        {
          code: 'IELTS-TODAY',
          title: 'IELTS Starting Today',
          startBand: 5.0,
          targetBand: 6.5,
          type: CourseType.GROUP,
          teacherId: teacherAId.toHexString(),
          startDate: todayStr,
        },
        adminId.toHexString(),
      );
      expect(result.status).toBe(CourseStatus.ACTIVE);
    });

    it('treats tomorrow at midnight VN as upcoming even when UTC is still today', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-12-12T13:00:00+07:00'));
      try {
        const result = await service.create({
          code: 'IELTS-VN', title: 'Tomorrow', startBand: 5, targetBand: 6.5,
          type: CourseType.GROUP, teacherId: teacherAId.toHexString(),
          startAt: '2026-12-13T00:00:00+07:00',
        }, adminActor);
        expect(result.status).toBe(CourseStatus.UPCOMING);
      } finally {
        jest.useRealTimers();
      }
    });

    it('should preserve explicitly passed status (e.g. ACTIVE or UPCOMING)', async () => {
      const result = await service.create(
        {
          code: 'IELTS-ACTIVE',
          title: 'IELTS Explicit Active',
          startBand: 5.0,
          targetBand: 6.5,
          type: CourseType.GROUP,
          teacherId: teacherAId.toHexString(),
          status: CourseStatus.ACTIVE,
        },
        adminId.toHexString(),
      );
      expect(result.status).toBe(CourseStatus.ACTIVE);
    });

    it('rejects non-HTTPS defaultMeetUrl and weeklySchedule[].meetUrl in CreateCourseDto and UpdateCourseDto (HIGH-05)', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      });

      await expect(
        pipe.transform(
          {
            code: 'IELTS-XSS',
            title: 'Course XSS',
            startBand: 5.0,
            targetBand: 6.5,
            defaultMeetUrl: 'javascript:alert(1)',
          },
          { type: 'body', metatype: CreateCourseDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            defaultMeetUrl: 'http://insecure.meet.example.com/room',
          },
          { type: 'body', metatype: UpdateCourseDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            weeklySchedule: [
              {
                dayOfWeek: 1,
                startTimeHm: '19:00',
                endTimeHm: '21:00',
                meetUrl: 'javascript:evil()',
              },
            ],
          },
          { type: 'body', metatype: UpdateCourseDto },
        ),
      ).rejects.toThrow(BadRequestException);

      const valid = await pipe.transform(
        {
          defaultMeetUrl: 'https://meet.google.com/abc-defg-hij',
          weeklySchedule: [
            {
              dayOfWeek: 1,
              startTimeHm: '19:00',
              endTimeHm: '21:00',
              meetUrl: 'https://meet.google.com/xyz-uvwx-rst',
            },
          ],
        },
        { type: 'body', metatype: UpdateCourseDto },
      );
      expect(valid.defaultMeetUrl).toBe('https://meet.google.com/abc-defg-hij');
    });
  });

  describe('RBAC & Ownership', () => {
    it('should prevent Teacher B from viewing Teacher A course', async () => {
      await expect(
        service.findById(courseId.toHexString(), teacherBActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should prevent Teacher B from updating Teacher A course', async () => {
      await expect(
        service.update(courseId.toHexString(), { title: 'Hacked' }, teacherBActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should prevent Teacher A from reassigning teacherId', async () => {
      await expect(
        service.update(
          courseId.toHexString(),
          { teacherId: teacherBId.toHexString() },
          teacherAActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should prevent Student from viewing unenrolled course', async () => {
      enrollmentModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });
      await expect(
        service.findById(courseId.toHexString(), studentActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow Student to view actively enrolled course', async () => {
      enrollmentModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ _id: new Types.ObjectId() }),
      });
      const course = await service.findById(courseId.toHexString(), studentActor);
      expect(course.code).toBe('IELTS-01');
    });

    it('should throw NotFoundException for invalid ObjectId', async () => {
      await expect(service.findById('bad-id', adminActor)).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove (no hard-delete with history)', () => {
    it('should throw ConflictException when active enrollments exist', async () => {
      enrollmentModel.countDocuments
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(2) })
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(2) });

      await expect(service.remove(courseId.toHexString())).rejects.toThrow(ConflictException);
      expect(courseModel.deleteOne).not.toHaveBeenCalled();
    });

    it('should archive instead of hard-deleting when assignment history exists', async () => {
      enrollmentModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      assignmentModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(3) });

      const result = await service.remove(courseId.toHexString());
      expect(result.archived).toBe(true);
      expect(courseModel.deleteOne).not.toHaveBeenCalled();
    });

    it('should allow deleting unused draft course with no history', async () => {
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...sampleCourse, status: CourseStatus.DRAFT }),
      });
      enrollmentModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      assignmentModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });
      lessonModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(0) });

      const result = await service.remove(courseId.toHexString());
      expect(result.deleted).toBe(true);
      expect(courseModel.deleteOne).toHaveBeenCalled();
    });
  });

  describe('update type transitions (1:1 enrollment sync)', () => {
    it('sets isOneToOneActive: true on active enrollment inside transaction when transitioning GROUP -> ONE_TO_ONE', async () => {
      const mockSession = {
        withTransaction: jest.fn().mockImplementation(async (cb: any) => await cb()),
        endSession: jest.fn().mockResolvedValue(true),
      };
      const connectionMock = {
        startSession: jest.fn().mockResolvedValue(mockSession),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          CoursesService,
          { provide: getModelToken(Course.name), useValue: courseModel },
          { provide: getModelToken(Enrollment.name), useValue: enrollmentModel },
          { provide: getModelToken(User.name), useValue: userModel },
          { provide: getModelToken(Assignment.name), useValue: assignmentModel },
          { provide: getModelToken(Lesson.name), useValue: lessonModel },
          { provide: getConnectionToken(), useValue: connectionMock },
        ],
      }).compile();
      const txService = module.get<CoursesService>(CoursesService);

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...sampleCourse, type: CourseType.GROUP }),
      });
      enrollmentModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(1) }),
        exec: jest.fn().mockResolvedValue(1),
      });
      courseModel.findByIdAndUpdate.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ ...sampleCourse, type: CourseType.ONE_TO_ONE }),
        }),
      });

      const updated = await txService.update(
        courseId.toHexString(),
        { type: CourseType.ONE_TO_ONE },
        adminActor,
      );

      expect(updated.type).toBe(CourseType.ONE_TO_ONE);
      expect(connectionMock.startSession).toHaveBeenCalledTimes(1);
      expect(mockSession.withTransaction).toHaveBeenCalledTimes(1);
      expect(enrollmentModel.updateMany).toHaveBeenCalledWith(
        { courseId, status: EnrollmentStatus.ACTIVE },
        { $set: { isOneToOneActive: true } },
        expect.objectContaining({ session: mockSession }),
      );
      expect(mockSession.endSession).toHaveBeenCalledTimes(1);
    });

    it('unsets isOneToOneActive on enrollments when transitioning ONE_TO_ONE -> GROUP', async () => {
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...sampleCourse, type: CourseType.ONE_TO_ONE }),
      });
      courseModel.findByIdAndUpdate.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ ...sampleCourse, type: CourseType.GROUP }),
        }),
      });

      const updated = await service.update(
        courseId.toHexString(),
        { type: CourseType.GROUP },
        adminActor,
      );

      expect(updated.type).toBe(CourseType.GROUP);
      expect(enrollmentModel.updateMany).toHaveBeenCalledWith(
        { courseId },
        { $unset: { isOneToOneActive: '' } },
      );
    });
  });

  describe('Teacher pending_approval workflow & Weekly schedule auto-generation', () => {
    it('forces status = PENDING_APPROVAL and teacherId = actor._id when Teacher creates a course', async () => {
      const created = await service.create(
        {
          code: 'ielts-tch-new',
          title: 'IELTS Teacher Proposed Course',
          startBand: 5.5,
          targetBand: 7.0,
          type: CourseType.GROUP,
          teacherId: teacherBId.toHexString(), // attempts another teacherId
          status: CourseStatus.ACTIVE, // attempts immediate active
        } as any,
        teacherAActor,
      );

      expect(created.status).toBe((CourseStatus as any).PENDING_APPROVAL ?? 'pending_approval');
      expect(created.teacherId).toEqual(teacherAId);
    });

    it('blocks Teacher from self-activating a PENDING_APPROVAL course, while Admin approve() activates it', async () => {
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          status: 'pending_approval',
          teacherId: teacherAId,
        }),
      });

      await expect(
        service.update(
          courseId.toHexString(),
          { status: CourseStatus.ACTIVE },
          teacherAActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      courseModel.findOneAndUpdate.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            status: CourseStatus.ACTIVE,
            teacherId: teacherAId,
          }),
        }),
      });

      const approved = await (service as any).approve(courseId.toHexString(), adminActor);
      expect(approved.status).toBe(CourseStatus.ACTIVE);
    });

    it('refuses reapproval of a completed course without writing', async () => {
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({ ...sampleCourse, status: CourseStatus.COMPLETED }),
      });
      await expect(service.approve(courseId.toHexString(), adminActor)).rejects.toMatchObject({ status: 409 });
      expect(courseModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('auto-generates recurring weekly lessons in Asia/Ho_Chi_Minh and skips deletedScheduleSlotKeys & isManuallyEdited lessons', async () => {
      const insertedLessons: any[] = [];
      lessonModel.insertMany = jest.fn().mockImplementation(async (docs: any[]) => {
        insertedLessons.push(...docs);
        return docs;
      });
      lessonModel.deleteMany = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ deletedCount: 0 }),
      });

      // Simulate 1 existing manually-edited lesson on Monday 2026-12-07
      lessonModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                scheduleSlotKey: '2026-12-07|1|19:30',
                isManuallyEdited: true,
              },
            ]),
          }),
        }),
      });

      // Course from 2026-12-07 (Mon) to 2026-12-13 (Sun) with Mon (1) & Thu (4) 19:30-21:00,
      // where Thu 2026-12-10 was deleted by teacher, plus Wed (3) 20:00-21:30 active!
      const courseDoc: any = {
        _id: courseId,
        code: 'IELTS-WK-01',
        title: 'IELTS Intensive K15',
        status: CourseStatus.ACTIVE,
        startAt: new Date('2026-12-07T00:00:00+07:00'),
        endAt: new Date('2026-12-13T23:59:59+07:00'),
        defaultMeetUrl: 'https://meet.google.com/wk1-ielts-room',
        weeklySchedule: [
          { dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }, // Mon 2026-12-07 -> skipped (already manually edited)
          { dayOfWeek: 4, startTimeHm: '19:30', endTimeHm: '21:00' }, // Thu 2026-12-10 -> skipped (in deletedScheduleSlotKeys)
          { dayOfWeek: 3, startTimeHm: '20:00', endTimeHm: '21:30', title: 'Listening Lab' }, // Wed 2026-12-09 -> generated!
        ],
        deletedScheduleSlotKeys: ['2026-12-10|4|19:30'],
      };

      await (service as any).syncCourseWeeklyLessons(courseDoc, {
        replaceUntouchedFuture: true,
        referenceNow: new Date('2026-12-06T00:00:00.000Z'),
      });

      expect(lessonModel.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          courseId,
          isAutoGenerated: true,
          isManuallyEdited: { $ne: true },
        }),
      );
      expect(insertedLessons).toHaveLength(1);
      expect(insertedLessons[0].scheduleSlotKey).toBe('2026-12-09|3|20:00');
      expect(insertedLessons[0].title).toContain('Listening Lab');
      expect(insertedLessons[0].meetUrl).toBe('https://meet.google.com/wk1-ielts-room');
      // 20:00 +07:00 = 13:00 UTC
      expect(insertedLessons[0].startAt.toISOString()).toBe('2026-12-09T13:00:00.000Z');
      expect(insertedLessons[0].endAt.toISOString()).toBe('2026-12-09T14:30:00.000Z');
    });

    it('runs syncCourseWeeklyLessons AFTER runInTransaction completes on type-switching update and tolerates 11000 duplicate-key errors idempotently', async () => {
      const events: string[] = [];
      jest.spyOn(service as any, 'runInTransaction').mockImplementation(async (fn: any) => {
        events.push('tx:start');
        const res = await fn({ id: 'mock-tx-session' });
        events.push('tx:commit');
        return res;
      });

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          _id: courseId,
          type: 'group',
          teacherId: teacherAId,
          status: CourseStatus.ACTIVE,
        }),
      });
      enrollmentModel.countDocuments.mockReturnValue({
        session: jest.fn().mockReturnThis(),
        exec: jest.fn().mockResolvedValue(1),
      });
      (enrollmentModel as any).updateMany = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      });

      const updatedDoc = {
        ...sampleCourse,
        _id: courseId,
        code: 'IELTS-TX-01',
        title: 'Switched Course',
        type: 'one_to_one',
        status: CourseStatus.ACTIVE,
        startAt: new Date('2026-12-07T00:00:00+07:00'),
        weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }],
      };
      courseModel.findByIdAndUpdate.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockImplementation(async () => {
            events.push('tx:updated');
            return updatedDoc;
          }),
        }),
      });

      lessonModel.deleteMany = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ deletedCount: 0 }),
      });
      lessonModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]),
          }),
        }),
      });
      lessonModel.insertMany = jest.fn().mockImplementation(async (_docs: any[], opts?: any) => {
        events.push(`sync:insertMany:${Boolean(opts?.ordered === false)}`);
        const dupErr: any = new Error('E11000 duplicate key error');
        dupErr.code = 11000;
        dupErr.insertedDocs = [];
        throw dupErr;
      });

      await expect(
        service.update(
          courseId.toHexString(),
          {
            type: 'one_to_one' as any,
            weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }],
          },
          adminActor,
        ),
      ).resolves.toBeDefined();

      expect(events).toEqual([
        'tx:start',
        'tx:updated',
        'tx:commit',
        'sync:insertMany:true',
      ]);
    });

    it('syncAllActiveCourseWeeklyLessons populates 8-week (56-day) rolling future lessons across active courses', async () => {
      const refNow = new Date('2026-12-07T00:00:00+07:00'); // Monday
      const activeCourseDoc = {
        _id: courseId,
        code: 'IELTS-8WK',
        title: 'Rolling 8 Weeks',
        status: CourseStatus.ACTIVE,
        weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:00', endTimeHm: '20:30' }],
      };
      courseModel.find.mockReturnValue({
        exec: jest.fn().mockResolvedValue([activeCourseDoc]),
      });
      lessonModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]),
          }),
        }),
      });
      let insertedDocs: any[] = [];
      lessonModel.insertMany = jest.fn().mockImplementation(async (docs: any[]) => {
        insertedDocs = docs;
        return docs;
      });

      await (service as any).syncAllActiveCourseWeeklyLessons(refNow);
      // 8 weeks inclusive from Monday -> 9 Mondays (day 0, 7, 14, 21, 28, 35, 42, 49, 56) >= 8 slots (> 7 slots of 6-week window)
      expect(insertedDocs.length).toBeGreaterThanOrEqual(8);
    });

    it('populates accurate active studentCount in findAll and findById from active enrollments', async () => {
      const course2Id = new Types.ObjectId();
      courseModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([
                  { ...sampleCourse, _id: courseId },
                  { ...sampleCourse, _id: course2Id, code: 'IELTS-02' },
                ]),
              }),
            }),
          }),
        }),
      });
      courseModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(2) });

      (enrollmentModel as any).aggregate = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          { _id: courseId, count: 1 },
          { _id: course2Id, count: 2 },
        ]),
      });

      const res = await service.findAll(adminActor, { page: 1, limit: 15 });
      expect((res.items[0] as any).studentCount).toBe(1);
      expect((res.items[1] as any).studentCount).toBe(2);

      enrollmentModel.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(2),
      });
      const single = await service.findById(courseId.toHexString(), adminActor);
      expect((single as any).studentCount).toBe(2);
    });

    it('includes totalPages = Math.ceil(total / limit) on paginated responses in findAll, findMine, and getStudents', async () => {
      courseModel.find.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([{ ...sampleCourse, _id: courseId }]),
              }),
            }),
          }),
        }),
      });
      courseModel.countDocuments.mockReturnValue({ exec: jest.fn().mockResolvedValue(35) });
      (enrollmentModel as any).aggregate = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      });

      const adminPage: any = await service.findAll(adminActor, { page: 1, limit: 15 });
      expect(adminPage.totalPages).toBe(3);

      enrollmentModel.find.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ courseId }]),
        }),
      });
      const studentPage: any = await service.findMine(studentActor, { page: 1, limit: 15 });
      expect(studentPage.totalPages).toBe(3);

      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(sampleCourse),
      });
      enrollmentModel.find.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      enrollmentModel.countDocuments.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue(21),
      });
      const rosterPage: any = await service.getStudents(courseId.toHexString(), adminActor, 1, 10);
      expect(rosterPage.totalPages).toBe(3);
    });

    it('blocks dual-role { role: student, roles: [student, teacher] } from bypassing teacher ownership and grants full visibility to { role: teacher, roles: [teacher, admin] } (AUTH-01 & F-11)', async () => {
      const otherTeacherCourse = {
        ...sampleCourse,
        teacherId: new Types.ObjectId(),
      };
      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(otherTeacherCourse),
      });

      const dualStudentTeacher: any = {
        _id: new Types.ObjectId(),
        role: UserRole.STUDENT,
        roles: [UserRole.STUDENT, UserRole.TEACHER],
      };

      await expect(
        service.update(courseId.toHexString(), { title: 'Escalation Attempt' }, dualStudentTeacher),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.getStudents(courseId.toHexString(), dualStudentTeacher, 1, 10),
      ).rejects.toThrow(ForbiddenException);

      const dualTeacherAdmin: any = {
        _id: new Types.ObjectId(),
        role: UserRole.TEACHER,
        roles: [UserRole.TEACHER, UserRole.ADMIN],
      };
      courseModel.find.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([sampleCourse]),
              }),
            }),
          }),
        }),
      });
      courseModel.countDocuments.mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(1) });
      (enrollmentModel as any).aggregate = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
      });

      await service.findAll(dualTeacherAdmin, { page: 1, limit: 10 });
      expect(courseModel.find).toHaveBeenLastCalledWith({
        status: { $ne: CourseStatus.ARCHIVED },
      });
    });

    it('supports clearing startDate, endDate, and defaultMeetUrl by passing null in UpdateCourseDto and CoursesService.update (F-12)', async () => {
      const { plainToInstance } = await import('class-transformer');
      const { validate } = await import('class-validator');
      const { UpdateCourseDto } = await import('./dto/update-course.dto');

      const dtoInstance = plainToInstance(UpdateCourseDto, {
        startDate: null,
        endDate: null,
        defaultMeetUrl: null,
      });
      const validationErrors = await validate(dtoInstance);
      expect(validationErrors).toHaveLength(0);

      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: new Date('2026-10-01T00:00:00Z'),
          endAt: new Date('2026-12-31T00:00:00Z'),
          defaultMeetUrl: 'https://meet.google.com/abc-defg-hij',
          weeklySchedule: [],
        }),
      });
      courseModel.findByIdAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            weeklySchedule: [],
          }),
        }),
      });

      await service.update(
        courseId.toHexString(),
        { startDate: null, endDate: null, defaultMeetUrl: null } as any,
        adminActor,
      );

      expect(courseModel.findByIdAndUpdate).toHaveBeenCalledWith(
        courseId.toHexString(),
        expect.objectContaining({
          $unset: {
            startAt: '',
            endAt: '',
            defaultMeetUrl: '',
          },
        }),
        expect.objectContaining({ new: true }),
      );
    });

    it('excludes ARCHIVED courses by default in findAll, keeps PENDING_APPROVAL/COMPLETED out of UPCOMING, and blocks Teacher from setting DRAFT/ARCHIVED or reverting to PENDING_APPROVAL', async () => {
      const findMock = jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          skip: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              sort: jest.fn().mockReturnValue({
                exec: jest.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });
      courseModel.find = findMock;
      courseModel.countDocuments = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(0),
      });

      await service.findAll(adminActor, {});
      expect(findMock).toHaveBeenCalledWith({
        status: { $ne: CourseStatus.ARCHIVED },
      });

      findMock.mockClear();
      await service.findAll(adminActor, { status: CourseStatus.UPCOMING });
      const upcomingFilter = findMock.mock.calls[0][0];
      expect(upcomingFilter.$or).toEqual([
        { status: CourseStatus.UPCOMING, startAt: null },
        {
          status: { $in: [CourseStatus.ACTIVE, CourseStatus.UPCOMING] },
          startAt: { $gt: expect.any(Date) },
        },
      ]);
      await service.findAll(adminActor, { status: CourseStatus.ACTIVE });
      expect(findMock.mock.calls[1][0].$or[1].startAt.$lte).toEqual(upcomingFilter.$or[1].startAt.$gt);

      courseModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          status: CourseStatus.ACTIVE,
          teacherId: teacherAId,
        }),
      });

      await expect(
        service.update(courseId.toHexString(), { status: CourseStatus.DRAFT }, teacherAActor),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.update(courseId.toHexString(), { status: CourseStatus.ARCHIVED }, teacherAActor),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.update(
          courseId.toHexString(),
          { status: CourseStatus.PENDING_APPROVAL },
          teacherAActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('defaults endAt to startAt + 12 weeks (84 days) when endDate is blank on create or cleared on update while startAt exists', async () => {
      // 1. Create with startDate = 2026-11-01 and no endDate -> endAt = 2027-01-24 (84 days)
      const createdCourse = await service.create(
        {
          code: 'IELTS-12W',
          title: '12-Week Default Duration Course',
          startDate: '2026-11-01',
          teacherId: teacherAId.toHexString(),
        } as any,
        adminActor,
      );
      expect(createdCourse.endAt).toEqual(new Date('2027-01-24T00:00:00.000Z'));

      // 2. Update clearing ONLY endDate: null while course.startAt = 2026-11-01 -> sets endAt to 2027-01-24 (NOT $unset)
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: new Date('2026-11-01T00:00:00.000Z'),
          endAt: new Date('2026-12-31T00:00:00.000Z'),
          weeklySchedule: [],
        }),
      });
      courseModel.findByIdAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            startAt: new Date('2026-11-01T00:00:00.000Z'),
            endAt: new Date('2027-01-24T00:00:00.000Z'),
            weeklySchedule: [],
          }),
        }),
      });

      await service.update(courseId.toHexString(), { endDate: null } as any, adminActor);

      const updateCallArg =
        courseModel.findByIdAndUpdate.mock.calls[
          courseModel.findByIdAndUpdate.mock.calls.length - 1
        ][1];
      expect(updateCallArg.$set.endAt).toEqual(new Date('2027-01-24T00:00:00.000Z'));
      expect(updateCallArg.$unset?.endAt).toBeUndefined();

      // 3. Partial update adding startDate to an undated course without endDate -> defaults endAt to 12 weeks
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: undefined,
          endAt: undefined,
          weeklySchedule: [],
        }),
      });
      courseModel.findByIdAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            startAt: new Date('2026-11-01T00:00:00.000Z'),
            endAt: new Date('2027-01-24T00:00:00.000Z'),
            weeklySchedule: [],
          }),
        }),
      });

      await service.update(
        courseId.toHexString(),
        { startDate: '2026-11-01' } as any,
        adminActor,
      );
      const partialUpdateArg =
        courseModel.findByIdAndUpdate.mock.calls[
          courseModel.findByIdAndUpdate.mock.calls.length - 1
        ][1];
      expect(partialUpdateArg.$set.endAt).toEqual(new Date('2027-01-24T00:00:00.000Z'));

      // 4. Unrelated partial update (e.g. defaultMeetUrl / title) on an existing open-ended rolling course MUST NOT backfill a past endAt!
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: new Date('2026-01-01T00:00:00.000Z'),
          endAt: undefined,
          weeklySchedule: [],
        }),
      });
      courseModel.findByIdAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            title: 'Rolling Course Updated',
            startAt: new Date('2026-01-01T00:00:00.000Z'),
            endAt: undefined,
            weeklySchedule: [],
          }),
        }),
      });

      await service.update(
        courseId.toHexString(),
        { title: 'Rolling Course Updated' } as any,
        adminActor,
      );
      const unrelatedUpdateArg =
        courseModel.findByIdAndUpdate.mock.calls[
          courseModel.findByIdAndUpdate.mock.calls.length - 1
        ][1];
      expect(unrelatedUpdateArg.$set.endAt).toBeUndefined();
    });

    it('C-01 & M-03: handles ValidationPipe date transforms (null, "", whitespace, invalid 400), preserves rolling course future lessons on defaultMeetUrl/weeklySchedule/unchanged-startDate/1:1 PATCH, and restores lessons if sync fails mid-flight', async () => {
      const { ValidationPipe } = await import('@nestjs/common');
      const { UpdateCourseDto } = await import('./dto/update-course.dto');
      const { CreateCourseDto } = await import('./dto/create-course.dto');

      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      });

      // 1. M-03 ValidationPipe: "", whitespace -> null; omitted -> undefined; invalid -> 400
      const transformedEmpty = await pipe.transform(
        { endDate: '', startAt: '   ' },
        { type: 'body', metatype: UpdateCourseDto },
      );
      expect(transformedEmpty.endDate).toBeNull();
      expect(transformedEmpty.startAt).toBeNull();
      expect(transformedEmpty.startDate).toBeUndefined();

      const transformedOmitted = await pipe.transform(
        { title: 'Only Title Changed' },
        { type: 'body', metatype: UpdateCourseDto },
      );
      expect(transformedOmitted.startDate).toBeUndefined();
      expect(transformedOmitted.endDate).toBeUndefined();

      await expect(
        pipe.transform(
          { endDate: 'not-a-valid-date' },
          { type: 'body', metatype: UpdateCourseDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            code: 'BAD-DATE-1',
            title: 'Invalid Date Create',
            startBand: 5,
            targetBand: 6.5,
            startDate: '2026-99-99',
          },
          { type: 'body', metatype: CreateCourseDto },
        ),
      ).rejects.toThrow(BadRequestException);

      // 2. M-03: PATCH { endDate: "" } transformed through ValidationPipe resets endAt to startAt + 84 days (including leap year 2028-02-29 + 84d = 2028-05-23 & UTC midnight shift)
      const leapStart = new Date('2028-02-28T18:00:00.000Z'); // 2028-02-29 01:00 GMT+7
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: leapStart,
          endAt: new Date('2028-08-01T00:00:00.000Z'),
          weeklySchedule: [],
        }),
      });
      courseModel.findByIdAndUpdate.mockReturnValueOnce({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            startAt: leapStart,
            endAt: new Date(leapStart.getTime() + 84 * 86_400_000),
            weeklySchedule: [],
          }),
        }),
      });
      const dtoClearEmpty = await pipe.transform(
        { endDate: '' },
        { type: 'body', metatype: UpdateCourseDto },
      );
      await service.update(courseId.toHexString(), dtoClearEmpty, adminActor);
      const clearEmptyArg =
        courseModel.findByIdAndUpdate.mock.calls[
          courseModel.findByIdAndUpdate.mock.calls.length - 1
        ][1];
      expect(clearEmptyArg.$set.endAt).toEqual(new Date('2028-05-22T18:00:00.000Z')); // 2028-05-23 01:00 GMT+7

      // 3. C-01: Rolling course (startAt = 2026-01-01, endAt = undefined) PATCH defaultMeetUrl + unchanged startDate keeps endAt=undefined and generates future lessons!
      const rollingStart = new Date('2026-01-01T00:00:00.000Z');
      courseModel.findById.mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue({
          ...sampleCourse,
          startAt: rollingStart,
          endAt: undefined,
          defaultMeetUrl: 'https://meet.google.com/old-room',
          weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }],
        }),
      });
      courseModel.findByIdAndUpdate.mockImplementationOnce((_id: string, upd: any) => ({
        populate: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            ...sampleCourse,
            startAt: rollingStart,
            endAt: upd.$set?.endAt, // will be undefined if not backfilled!
            defaultMeetUrl: upd.$set?.defaultMeetUrl,
            weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }],
          }),
        }),
      }));
      const futureGenerated: any[] = [];
      lessonModel.deleteMany = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      });
      lessonModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]),
          }),
        }),
      });
      lessonModel.insertMany = jest.fn().mockImplementation(async (docs: any[]) => {
        futureGenerated.push(...docs);
        return docs;
      });

      await service.update(
        courseId.toHexString(),
        {
          startDate: '2026-01-01', // re-sent unchanged from form
          defaultMeetUrl: 'https://meet.google.com/new-rolling-room',
        } as any,
        adminActor,
      );
      const rollingMeetArg =
        courseModel.findByIdAndUpdate.mock.calls[
          courseModel.findByIdAndUpdate.mock.calls.length - 1
        ][1];
      expect(rollingMeetArg.$set.endAt).toBeUndefined();
      expect(futureGenerated.length).toBeGreaterThan(0);
      expect(futureGenerated[0].meetUrl).toBe('https://meet.google.com/new-rolling-room');

      // 4. C-01: Mid-sync insertMany failure restores backed-up untouched future auto-generated lessons
      const futureBackupDoc = {
        _id: new Types.ObjectId(),
        courseId,
        title: 'Future Auto Lesson',
        scheduleSlotKey: '2099-01-05|1|19:30',
        isAutoGenerated: true,
        isManuallyEdited: false,
        startAt: new Date('2099-01-05T12:30:00.000Z'),
        endAt: new Date('2099-01-05T14:00:00.000Z'),
      };
      const restoredDocs: any[] = [];
      lessonModel.find = jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([futureBackupDoc]),
          }),
        }),
      });
      lessonModel.insertMany = jest
        .fn()
        .mockRejectedValueOnce(new Error('Simulated transient DB write error'))
        .mockImplementationOnce(async (docs: any[]) => {
          restoredDocs.push(...docs);
          return docs;
        });

      await expect(
        (service as any).syncCourseWeeklyLessons(
          {
            _id: courseId,
            code: 'IELTS-ROLL',
            title: 'Rolling',
            status: CourseStatus.ACTIVE,
            startAt: rollingStart,
            endAt: undefined,
            weeklySchedule: [{ dayOfWeek: 1, startTimeHm: '19:30', endTimeHm: '21:00' }],
          },
          {
            replaceUntouchedFuture: true,
            referenceNow: new Date('2026-12-16T00:00:00.000Z'),
          },
        ),
      ).rejects.toThrow('Simulated transient DB write error');
      expect(restoredDocs).toHaveLength(1);
      expect(restoredDocs[0].scheduleSlotKey).toBe('2099-01-05|1|19:30');
    });
  });
});

