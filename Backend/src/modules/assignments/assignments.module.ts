import { ExtensionRequest, ExtensionRequestSchema } from 'src/database/schemas/extension-request.schema';
import { ExamAttemptsModule } from '../exam-attempts/exam-attempts.module';
import { AssignmentProgressService } from './assignment-progress.service';
import { PenaltyTransaction, PenaltyTransactionSchema } from 'src/database/schemas/penalty-transaction.schema';
import { StudentProfile, StudentProfileSchema } from 'src/database/schemas/student-profile.schema';
import { ExamAttempt, ExamAttemptSchema } from 'src/database/schemas/exam-attempt.schema';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Exercise, ExerciseSchema } from 'src/database/schemas/exercise.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import { Submission, SubmissionSchema } from 'src/database/schemas/submission.schema';
import {
  TranslationSubmission,
  TranslationSubmissionSchema,
} from 'src/database/schemas/translation-submission.schema';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { AuditModule } from 'src/modules/audit/audit.module';

@Module({
  imports: [
    ExamAttemptsModule,
    MongooseModule.forFeature([
      { name: PenaltyTransaction.name, schema: PenaltyTransactionSchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Exercise.name, schema: ExerciseSchema },
      { name: ExtensionRequest.name, schema: ExtensionRequestSchema },
      { name: ExamAttempt.name, schema: ExamAttemptSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Submission.name, schema: SubmissionSchema },
      { name: TranslationSubmission.name, schema: TranslationSubmissionSchema },
    ]),
    NotificationsModule,
    AuditModule,
  ],
  controllers: [AssignmentsController],
  providers: [AssignmentsService, AssignmentProgressService],
  exports: [AssignmentsService],
})
export class AssignmentsModule {}

