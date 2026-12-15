import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AudioAsset, AudioAssetSchema } from 'src/database/schemas/audio-asset.schema';
import {
  DictationExercise,
  DictationExerciseSchema,
} from 'src/database/schemas/dictation-exercise.schema';
import {
  DictationProgress,
  DictationProgressSchema,
} from 'src/database/schemas/dictation-progress.schema';
import {
  DictationController,
  TeacherDictationController,
} from './dictation.controller';
import { DictationService } from './dictation.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DictationExercise.name, schema: DictationExerciseSchema },
      { name: DictationProgress.name, schema: DictationProgressSchema },
      { name: AudioAsset.name, schema: AudioAssetSchema },
    ]),
  ],
  controllers: [DictationController, TeacherDictationController],
  providers: [DictationService],
  exports: [DictationService],
})
export class DictationModule {}
