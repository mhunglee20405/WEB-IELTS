import { ExamAttemptsModule } from '../exam-attempts/exam-attempts.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExtensionsController } from './extensions.controller';
import { ExtensionsService } from './extensions.service';
import {
  ExtensionRequest,
  ExtensionRequestSchema,
} from 'src/database/schemas/extension-request.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import {
  PenaltyTransaction,
  PenaltyTransactionSchema,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentProfile,
  StudentProfileSchema,
} from 'src/database/schemas/student-profile.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import { DailyGoal, DailyGoalSchema } from 'src/database/schemas/daily-goal.schema';
import { User, UserSchema } from 'src/database/schemas/user.schema';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AuditModule } from 'src/modules/audit/audit.module';

@Module({
  imports: [
    ExamAttemptsModule,
    MongooseModule.forFeature([
      { name: ExtensionRequest.name, schema: ExtensionRequestSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: Course.name, schema: CourseSchema },
      { name: PenaltyTransaction.name, schema: PenaltyTransactionSchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: DailyGoal.name, schema: DailyGoalSchema },
      { name: User.name, schema: UserSchema },
    ]),
    NotificationsModule,
    AuditModule,
  ],
  controllers: [ExtensionsController],
  providers: [ExtensionsService],
  exports: [ExtensionsService],
})
export class ExtensionRequestsModule {}

