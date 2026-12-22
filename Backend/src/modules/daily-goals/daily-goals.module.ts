import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import { StudentAssignment, StudentAssignmentSchema } from 'src/database/schemas/student-assignment.schema';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DailyGoalsController } from './daily-goals.controller';
import { DailyGoalsService } from './daily-goals.service';
import { DailyGoal, DailyGoalSchema } from 'src/database/schemas/daily-goal.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import {
  DictationExercise,
  DictationExerciseSchema,
} from 'src/database/schemas/dictation-exercise.schema';
import {
  DictationProgress,
  DictationProgressSchema,
} from 'src/database/schemas/dictation-progress.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import {
  TranslationSubmission,
  TranslationSubmissionSchema,
} from 'src/database/schemas/translation-submission.schema';
import {
  ExtensionRequest,
  ExtensionRequestSchema,
} from 'src/database/schemas/extension-request.schema';

@Module({
  imports: [
    NotificationsModule,
    MongooseModule.forFeature([
      { name: Assignment.name, schema: AssignmentSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: DailyGoal.name, schema: DailyGoalSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: DictationExercise.name, schema: DictationExerciseSchema },
      { name: DictationProgress.name, schema: DictationProgressSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: TranslationSubmission.name, schema: TranslationSubmissionSchema },
      { name: ExtensionRequest.name, schema: ExtensionRequestSchema },
    ]),
  ],
  controllers: [DailyGoalsController],
  providers: [DailyGoalsService],
  exports: [DailyGoalsService],
})
export class DailyGoalsModule {}
