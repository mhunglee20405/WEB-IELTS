import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MockExamsController } from './mock-exams.controller';
import { MockExamsService } from './mock-exams.service';
import {
  MockExamSession,
  MockExamSessionSchema,
} from 'src/database/schemas/mock-exam-session.schema';
import {
  MockExamParticipation,
  MockExamParticipationSchema,
} from 'src/database/schemas/mock-exam-participation.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { ExamAttempt, ExamAttemptSchema } from 'src/database/schemas/exam-attempt.schema';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import { User, UserSchema } from 'src/database/schemas/user.schema';
import { ExamAttemptsModule } from 'src/modules/exam-attempts/exam-attempts.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: MockExamSession.name, schema: MockExamSessionSchema },
      { name: MockExamParticipation.name, schema: MockExamParticipationSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: ExamAttempt.name, schema: ExamAttemptSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: User.name, schema: UserSchema },
    ]),
    ExamAttemptsModule,
  ],
  controllers: [MockExamsController],
  providers: [MockExamsService],
  exports: [MockExamsService],
})
export class MockExamsModule {}
