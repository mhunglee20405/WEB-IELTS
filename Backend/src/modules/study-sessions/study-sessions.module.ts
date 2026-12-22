import { DailyGoalsModule } from '../daily-goals/daily-goals.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Course, CourseSchema } from 'src/database/schemas/course.schema';
import { Enrollment, EnrollmentSchema } from 'src/database/schemas/enrollment.schema';
import { Lesson, LessonSchema } from 'src/database/schemas/lesson.schema';
import {
  StudentProfile,
  StudentProfileSchema,
} from 'src/database/schemas/student-profile.schema';
import {
  StudentStudyDaily,
  StudentStudyDailySchema,
} from 'src/database/schemas/student-study-daily.schema';
import {
  MockExamParticipation,
  MockExamParticipationSchema,
} from 'src/database/schemas/mock-exam-participation.schema';
import { StudySessionsController } from './study-sessions.controller';
import { StudySessionsService } from './study-sessions.service';

@Module({
  imports: [
    DailyGoalsModule,
    MongooseModule.forFeature([
      { name: StudentStudyDaily.name, schema: StudentStudyDailySchema },
      { name: StudentProfile.name, schema: StudentProfileSchema },
      { name: Course.name, schema: CourseSchema },
      { name: Enrollment.name, schema: EnrollmentSchema },
      { name: Lesson.name, schema: LessonSchema },
      { name: MockExamParticipation.name, schema: MockExamParticipationSchema },
    ]),
  ],
  controllers: [StudySessionsController],
  providers: [StudySessionsService],
  exports: [StudySessionsService],
})
export class StudySessionsModule {}
