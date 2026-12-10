import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  PassageVocab,
  PassageVocabSchema,
} from 'src/database/schemas/passage-vocab.schema';
import {
  UserVocabNotebook,
  UserVocabNotebookSchema,
} from 'src/database/schemas/user-vocab-notebook.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import {
  TeacherVocabularyController,
  VocabularyController,
} from './vocabulary.controller';
import { VocabularyService } from './vocabulary.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: PassageVocab.name, schema: PassageVocabSchema },
      { name: UserVocabNotebook.name, schema: UserVocabNotebookSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
    ]),
  ],
  controllers: [TeacherVocabularyController, VocabularyController],
  providers: [VocabularyService],
  exports: [VocabularyService, MongooseModule],
})
export class VocabularyModule {}
