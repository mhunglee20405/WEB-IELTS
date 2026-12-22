import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { DailyGoal, DailyGoalSchema } from 'src/database/schemas/daily-goal.schema';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PenaltiesController } from './penalties.controller';
import { PenaltiesService } from './penalties.service';
import {
  PenaltyTransaction,
  PenaltyTransactionSchema,
} from 'src/database/schemas/penalty-transaction.schema';
import {
  StudentProfile,
  StudentProfileSchema,
} from 'src/database/schemas/student-profile.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import { Lesson, LessonSchema } from 'src/database/schemas/lesson.schema';
import { User, UserSchema } from 'src/database/schemas/user.schema';
import { AuditModule } from 'src/modules/audit/audit.module';

@Module({
  imports: [
    NotificationsModule,
    MongooseModule.forFeature([
      { name: DailyGoal.name, schema: DailyGoalSchema },
      { name: PenaltyTransaction.name, schema: PenaltyTransactionSchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: Lesson.name, schema: LessonSchema },
      { name: User.name, schema: UserSchema },
    ]),
    AuditModule,
  ],
  controllers: [PenaltiesController],
  providers: [PenaltiesService],
  exports: [PenaltiesService],
})
export class PenaltyModule {}

