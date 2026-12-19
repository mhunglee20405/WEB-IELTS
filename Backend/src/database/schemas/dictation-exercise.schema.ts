import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { DictationKind, ExamDifficulty, ExamTestStatus } from './enums';

@Schema({ _id: true })
export class DictationSentence {
  _id?: Types.ObjectId;

  @Prop({ required: true, min: 1 })
  order: number;

  @Prop({ required: true, trim: true })
  text: string;

  /** Optional segment start time in seconds on the exercise audio track */
  @Prop({ type: Number, min: 0 })
  startTime?: number;

  /** Optional segment end time in seconds on the exercise audio track */
  @Prop({ type: Number, min: 0 })
  endTime?: number;

  /** Optional per-sentence audio asset reference */
  @Prop({ type: Types.ObjectId })
  audioAssetId?: Types.ObjectId;

  /** Optional per-sentence static/external playback URL (never a short-lived signed URL) */
  @Prop({ trim: true })
  audioPlaybackUrl?: string;

  /** Optional Vietnamese translation revealed after completing the sentence */
  @Prop({ trim: true })
  translationVi?: string;

  /** Optional source Listening section ordinal (1..4) for FULL_TEST imports */
  @Prop({ type: Number, min: 1 })
  sectionOrdinal?: number;

  /** Optional source Listening section title for FULL_TEST imports */
  @Prop({ trim: true })
  sectionTitle?: string;
}

export const DictationSentenceSchema = SchemaFactory.createForClass(DictationSentence);

@Schema({ _id: false })
export class DictationDraftSnapshot {
  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ trim: true })
  subtitle?: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({
    type: String,
    enum: Object.values(DictationKind),
    default: DictationKind.LISTENING_SECTION,
  })
  kind?: DictationKind;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest' })
  sourceExamTestId?: Types.ObjectId;

  @Prop({ trim: true })
  sourcePartId?: string;

  @Prop({
    type: String,
    enum: Object.values(ExamDifficulty),
    default: ExamDifficulty.INTERMEDIATE,
  })
  difficulty: ExamDifficulty;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ type: Types.ObjectId })
  audioAssetId?: Types.ObjectId;

  @Prop({ trim: true })
  audioPlaybackUrl?: string;

  @Prop({ type: [DictationSentenceSchema], required: true, default: [] })
  sentences: DictationSentence[];

  @Prop()
  updatedAt?: Date;
}

export const DictationDraftSnapshotSchema =
  SchemaFactory.createForClass(DictationDraftSnapshot);

export type DictationExerciseDocument = DictationExercise & Document;

@Schema({ timestamps: true, collection: 'dictation_exercises' })
export class DictationExercise {
  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ trim: true })
  subtitle?: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({
    type: String,
    enum: Object.values(DictationKind),
    default: DictationKind.LISTENING_SECTION,
  })
  kind: DictationKind;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest' })
  sourceExamTestId?: Types.ObjectId;

  @Prop({ trim: true })
  sourcePartId?: string;

  @Prop({
    type: String,
    enum: Object.values(ExamDifficulty),
    default: ExamDifficulty.INTERMEDIATE,
  })
  difficulty: ExamDifficulty;

  @Prop({ type: [String], default: [] })
  tags: string[];

  /** Optional full audio asset reference (used with sentence startTime/endTime segments) */
  @Prop({ type: Types.ObjectId })
  audioAssetId?: Types.ObjectId;

  /** Optional full static/external audio playback URL (never a short-lived signed URL) */
  @Prop({ trim: true })
  audioPlaybackUrl?: string;

  @Prop({ type: [DictationSentenceSchema], required: true, default: [] })
  sentences: DictationSentence[];

  /** Incremented whenever published sentences change */
  @Prop({ required: true, default: 1, min: 1 })
  contentVersion: number;

  /** Monotonic authoring revision used to prevent concurrent teacher tab overwrites */
  @Prop({ required: true, default: 1, min: 1 })
  editRevision: number;

  /** Canonical signature of sentences from the most recent PUBLISHED state */
  @Prop()
  lastPublishedSignature?: string;

  /** Isolated working draft when editing an already PUBLISHED (or draft-bearing ARCHIVED) exercise */
  @Prop({ type: DictationDraftSnapshotSchema })
  draft?: DictationDraftSnapshot;

  @Prop({
    type: String,
    enum: Object.values(ExamTestStatus),
    default: ExamTestStatus.DRAFT,
  })
  status: ExamTestStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop()
  publishedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const DictationExerciseSchema = SchemaFactory.createForClass(DictationExercise);

DictationExerciseSchema.index({ status: 1, publishedAt: -1, createdAt: -1 });
DictationExerciseSchema.index({ status: 1, difficulty: 1, publishedAt: -1 });
DictationExerciseSchema.index({ status: 1, kind: 1, publishedAt: -1 });
DictationExerciseSchema.index({ sourceExamTestId: 1, status: 1 });
DictationExerciseSchema.index({ createdBy: 1, status: 1, updatedAt: -1 });
