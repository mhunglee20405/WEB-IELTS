import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { User, UserSchema } from 'src/database/schemas/user.schema';
import {
  StudentProfile,
  StudentProfileSchema,
} from 'src/database/schemas/student-profile.schema';
import {
  TeacherProfile,
  TeacherProfileSchema,
} from 'src/database/schemas/teacher-profile.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import {
  StudentStudyDaily,
  StudentStudyDailySchema,
} from 'src/database/schemas/student-study-daily.schema';
import { Lesson, LessonSchema } from 'src/database/schemas/lesson.schema';
import {
  ExtensionRequest,
  ExtensionRequestSchema,
} from 'src/database/schemas/extension-request.schema';
import {
  PenaltyTransaction,
  PenaltyTransactionSchema,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import {
  Assignment,
  AssignmentSchema,
} from 'src/database/schemas/assignment.schema';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: TeacherProfile.name, schema: TeacherProfileSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: StudentStudyDaily.name, schema: StudentStudyDailySchema },
      { name: Lesson.name, schema: LessonSchema },
      { name: ExtensionRequest.name, schema: ExtensionRequestSchema },
      { name: PenaltyTransaction.name, schema: PenaltyTransactionSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Assignment.name, schema: AssignmentSchema },
    ]),
    AuditModule,
    forwardRef(() => AuthModule),
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

