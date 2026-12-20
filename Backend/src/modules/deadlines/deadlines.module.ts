import { DictationExercise, DictationExerciseSchema } from 'src/database/schemas/dictation-exercise.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { ExamAttemptsModule } from '../exam-attempts/exam-attempts.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DeadlinesController } from './deadlines.controller';
import { DeadlinesService } from './deadlines.service';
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
import {
  DictationProgress,
  DictationProgressSchema,
} from 'src/database/schemas/dictation-progress.schema';
import {
  TranslationSubmission,
  TranslationSubmissionSchema,
} from 'src/database/schemas/translation-submission.schema';
import {
  ExtensionRequest,
  ExtensionRequestSchema,
} from 'src/database/schemas/extension-request.schema';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';

@Module({
  imports: [
    ExamAttemptsModule,
    MongooseModule.forFeature([
      { name: DictationExercise.name, schema: DictationExerciseSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: Course.name, schema: CourseSchema },
      { name: PenaltyTransaction.name, schema: PenaltyTransactionSchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: DailyGoal.name, schema: DailyGoalSchema },
      { name: DictationProgress.name, schema: DictationProgressSchema },
      { name: TranslationSubmission.name, schema: TranslationSubmissionSchema },
      { name: ExtensionRequest.name, schema: ExtensionRequestSchema },
    ]),
    NotificationsModule,
  ],
  controllers: [DeadlinesController],
  providers: [DeadlinesService],
  exports: [DeadlinesService],
})
export class DeadlinesModule {}

