import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ _id: false })
export class DictationSentenceStat {
  @Prop({ trim: true })
  sentenceId?: string;

  @Prop({ required: true, min: 0 })
  sentenceIndex: number;

  @Prop({ required: true, default: 0, min: 0, max: 50 })
  listenCount: number;

  @Prop({ required: true, default: 0, min: 0 })
  attempts: number;

  @Prop({ required: true, default: 0, min: 0, max: 5 })
  hintsUsed: number;

  @Prop({ required: true, default: false })
  completed: boolean;

  @Prop({ required: true, default: false })
  incomplete: boolean;

  @Prop({ type: Boolean, default: false })
  skipped?: boolean;

  @Prop({ trim: true })
  userText?: string;

  @Prop({ type: Date, required: false })
  completedAt?: Date;
}

export const DictationSentenceStatSchema = SchemaFactory.createForClass(DictationSentenceStat);

export type DictationProgressDocument = DictationProgress & Document;

@Schema({ timestamps: true, collection: 'dictation_progresses' })
export class DictationProgress {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'DictationExercise', required: true })
  exerciseId: Types.ObjectId;

  @Prop({ required: true, default: 0, min: 0 })
  currentSentenceIndex: number;

  @Prop({ type: [String], default: [] })
  completedSentenceIds: string[];

  @Prop({ type: [Number], default: [] })
  completedSentenceIndices: number[];

  @Prop({ type: [String], default: [] })
  incompleteSentenceIds: string[];

  @Prop({ type: [Number], default: [] })
  incompleteSentenceIndices: number[];

  @Prop({ type: [String], default: [] })
  skippedSentenceIds: string[];

  @Prop({ type: [DictationSentenceStatSchema], default: [] })
  sentenceStats: DictationSentenceStat[];

  // Kept across retries so resetting the exercise never revokes a past day's credit.
  @Prop({ type: Object, default: {} })
  correctByDate?: Record<string, string[]>;

  @Prop({ required: true, default: 0, min: 0 })
  totalListens: number;

  @Prop({ required: true, default: 0, min: 0 })
  revision: number;

  @Prop({ required: true, default: 0, min: 0 })
  resetCount: number;

  @Prop({ type: Number, min: 1 })
  contentVersion?: number;

  @Prop()
  completedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const DictationProgressSchema = SchemaFactory.createForClass(DictationProgress);

DictationProgressSchema.index({ studentId: 1, exerciseId: 1 }, { unique: true });
DictationProgressSchema.index({ studentId: 1, updatedAt: -1 });
