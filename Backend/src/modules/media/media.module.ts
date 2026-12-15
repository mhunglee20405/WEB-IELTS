import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Assignment, AssignmentSchema } from 'src/database/schemas/assignment.schema';
import { AudioAsset, AudioAssetSchema } from 'src/database/schemas/audio-asset.schema';
import {
  DictationExercise,
  DictationExerciseSchema,
} from 'src/database/schemas/dictation-exercise.schema';
import { ExamAttempt, ExamAttemptSchema } from 'src/database/schemas/exam-attempt.schema';
import { ExamTest, ExamTestSchema } from 'src/database/schemas/exam-test.schema';
import { Exercise, ExerciseSchema } from 'src/database/schemas/exercise.schema';
import { ImageAsset, ImageAssetSchema } from 'src/database/schemas/image-asset.schema';
import {
  StudentAssignment,
  StudentAssignmentSchema,
} from 'src/database/schemas/student-assignment.schema';
import { MediaController, MediaImagesController } from './media.controller';
import { MediaService } from './media.service';
import { S3StorageService } from './s3-storage.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AudioAsset.name, schema: AudioAssetSchema },
      { name: ImageAsset.name, schema: ImageAssetSchema },
      { name: DictationExercise.name, schema: DictationExerciseSchema },
      { name: ExamTest.name, schema: ExamTestSchema },
      { name: ExamAttempt.name, schema: ExamAttemptSchema },
      { name: Exercise.name, schema: ExerciseSchema },
      { name: Assignment.name, schema: AssignmentSchema },
      { name: StudentAssignment.name, schema: StudentAssignmentSchema },
    ]),
  ],
  controllers: [MediaController, MediaImagesController],
  providers: [MediaService, S3StorageService],
  exports: [MediaService, S3StorageService, MongooseModule],
})
export class MediaModule { }
