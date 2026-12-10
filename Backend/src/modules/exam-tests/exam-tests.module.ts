import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptSchema } from 'src/database/schemas/exam-attempt.schema';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import { Submission, SubmissionSchema } from 'src/database/schemas/submission.schema';
import { PassageVocab, PassageVocabSchema } from 'src/database/schemas/passage-vocab.schema';
import {
  ExamTestsController,
  TeacherExamTestsController,
} from './exam-tests.controller';
import { ExamTestsService } from './exam-tests.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: ExamAttempt.name, schema: ExamAttemptSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
      { name: Submission.name, schema: SubmissionSchema },
      { name: PassageVocab.name, schema: PassageVocabSchema },
    ]),
  ],
  controllers: [ExamTestsController, TeacherExamTestsController],
  providers: [ExamTestsService],
  exports: [ExamTestsService, MongooseModule],
})
export class ExamTestsModule {}

