import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import {
  ExamSkill,
  ExamMode,
  ExamDifficulty,
  ExamPreset,
  ExamTestPurpose,
  ExamTestStatus,
  ExamQuestionType,
  PartType,
} from './enums';

// ─── Embedded: ExamOption ─────────────────────────────────────────────────────

@Schema({ _id: false })
export class ExamOption {
  @Prop({ required: true })
  key: string;

  @Prop({ required: true })
  text: string;
}

// ─── Embedded: ExamGrading (server-only, never sent to client) ────────────────

@Schema({ _id: false })
export class ExamGrading {
  /** Accepted answer keys / strings */
  @Prop({ type: [String] })
  acceptedKeys: string[];

  /** Whether matching is case-sensitive (for fill/completion types) */
  @Prop({ default: false })
  caseSensitive: boolean;

  /** Max word count for completion types */
  @Prop()
  maxWords?: number;
}

// ─── Embedded: ExamQuestion ───────────────────────────────────────────────────

@Schema({ _id: false })
export class ExamQuestion {
  /** Global question number within the test (1-based) */
  @Prop({ required: true })
  number: number;

  @Prop({ required: true })
  prompt: string;

  @Prop({
    type: String,
    enum: Object.values(ExamQuestionType),
    required: true,
  })
  type: ExamQuestionType;

  @Prop({ required: true, min: 0 })
  points: number;

  /** Multiple-choice / matching options */
  @Prop({ type: [{ key: String, text: String }], default: undefined })
  options?: ExamOption[];

  /**
   * Grading data — server-side only.
   * select:false on a nested schema is not enforced by Mongoose for
   * sub-documents, so we do NOT use select:false here; callers must
   * use a response-mapper to strip this before sending to clients.
   */
  @Prop({ type: Object })
  grading?: ExamGrading;

  /** Optional answer explanation shown to student after submission */
  @Prop({ trim: true })
  explanation?: string;

  /** Max selections allowed for MULTIPLE_CHOICE_MULTIPLE */
  @Prop()
  maxSelections?: number;

  /** Optional visual label for blank completion items, e.g. "(1)" */
  @Prop({ trim: true })
  blankLabel?: string;

  /** Teacher/post-exam review reference paragraph locator (NEVER sent during active student attempt) */
  @Prop({ trim: true })
  referenceParagraph?: string;
}

export const ExamQuestionSchema = SchemaFactory.createForClass(ExamQuestion);

// ─── Embedded: QuestionGroup ──────────────────────────────────────────────────

@Schema({ _id: true })
export class QuestionGroup {
  @Prop()
  title?: string;

  @Prop()
  instruction?: string;

  @Prop({
    type: String,
    enum: Object.values(ExamQuestionType),
    required: true,
  })
  type: ExamQuestionType;

  @Prop({ required: true })
  order: number;

  /** Shared answer options for the whole group (e.g. matching headings pool) */
  @Prop({ type: [{ key: String, text: String }], default: undefined })
  sharedOptions?: ExamOption[];

  /** Max words allowed (completion types) */
  @Prop()
  maxWords?: number;

  /** Max selections allowed for MULTIPLE_CHOICE_MULTIPLE */
  @Prop()
  maxSelections?: number;

  /** Diagram / map / chart image URL for visual IELTS question groups */
  @Prop()
  diagramImageUrl?: string;

  /** Rich formatted HTML stimulus template containing numbered blanks (e.g. (1)_____) */
  @Prop()
  summaryTemplateHtml?: string;

  @Prop({ type: [ExamQuestionSchema], required: true, default: [] })
  questions: ExamQuestion[];
}

export const QuestionGroupSchema = SchemaFactory.createForClass(QuestionGroup);

// ─── Embedded: ExamPart ───────────────────────────────────────────────────────

@Schema({ _id: true })
export class ExamPart {
  /** 1-based position within the test */
  @Prop({ required: true })
  ordinal: number;

  @Prop({
    type: String,
    enum: Object.values(PartType),
    required: true,
  })
  type: PartType;

  @Prop({ required: true, trim: true })
  title: string;

  /** HTML passage / reading text (Reading tests) */
  @Prop()
  contentHtml?: string;

  /** Reference Vietnamese translation unlocked automatically after student completes their translation */
  @Prop()
  sampleTranslationHtml?: string;

  /** Minimum word count required for student translation submission (default 30) */
  @Prop({ type: Number, default: 30, min: 1 })
  minTranslationWords?: number;

  /** Reference to an audio asset (Listening tests) */
  @Prop({ type: Types.ObjectId })
  audioAssetId?: Types.ObjectId;

  /** Direct or resolved audio playback URL (e.g. /audio/section1.wav or CDN stream) */
  @Prop({ trim: true })
  audioPlaybackUrl?: string;

  /** Audio transcript for teachers and post-exam review */
  @Prop()
  transcript?: string;

  /** Whether pausing audio is permitted during test */
  @Prop({ default: true })
  audioAllowPause?: boolean;

  /** Whether seeking audio progress is permitted during test */
  @Prop({ default: true })
  audioAllowSeek?: boolean;

  /** Maximum allowed play count (null = unlimited) */
  @Prop({ type: Number, default: null })
  audioMaxPlayCount?: number;

  /** Time limit for this part in seconds (null = unlimited / follows fullDurationSeconds) */
  @Prop()
  durationSeconds?: number;

  @Prop({ type: [QuestionGroupSchema], required: true, default: [] })
  questionGroups: QuestionGroup[];
}

export const ExamPartSchema = SchemaFactory.createForClass(ExamPart);

// ─── Draft & Version Snapshot Shapes ──────────────────────────────────────────

export interface ExamTestDraftSnapshot {
  title?: string;
  subtitle?: string;
  description?: string;
  difficulty?: string;
  tags?: string[];
  examPreset?: ExamPreset;
  allowedModes?: ExamMode[];
  passScore?: number;
  fullDurationSeconds?: number;
  retryDurationSeconds?: number;
  translationEnabled?: boolean;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
  parts?: ExamPart[];
  draftVersion?: number;
  updatedAt?: Date;
}

export interface ExamTestVersionSnapshot {
  version: number;
  title?: string;
  subtitle?: string;
  description?: string;
  difficulty?: string;
  tags?: string[];
  examPreset?: ExamPreset;
  allowedModes?: ExamMode[];
  passScore?: number;
  fullDurationSeconds?: number;
  retryDurationSeconds?: number;
  translationEnabled?: boolean;
  purpose?: ExamTestPurpose;
  forecastQuarter?: string;
  forecastImageUrls?: string[];
  parts: ExamPart[];
  archivedAt?: Date;
}

// ─── Root: ExamTest ───────────────────────────────────────────────────────────

export type ExamTestDocument = ExamTest & Document;

@Schema({ timestamps: true, collection: 'exam_tests' })
export class ExamTest {
  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ trim: true })
  subtitle?: string;

  @Prop({
    type: String,
    enum: Object.values(ExamDifficulty),
    default: ExamDifficulty.TARGET_65,
  })
  difficulty: string;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({
    type: String,
    enum: Object.values(ExamSkill),
    required: true,
  })
  skill: ExamSkill;

  @Prop({ trim: true })
  description?: string;

  @Prop({
    type: String,
    enum: Object.values(ExamPreset),
    default: ExamPreset.IELTS_ACADEMIC,
  })
  examPreset: ExamPreset;

  /** Which attempt modes are allowed for this test */
  @Prop({
    type: [String],
    enum: Object.values(ExamMode),
    default: [ExamMode.PART, ExamMode.FULL],
  })
  allowedModes: ExamMode[];

  /** Minimum score (%) to pass */
  @Prop({ default: 70, min: 0, max: 100 })
  passScore: number;

  /** Total duration in seconds for FULL mode */
  @Prop()
  fullDurationSeconds?: number;

  /** Listening replays, 0 or omitted means no per-attempt timer. */
  @Prop({ min: 0 })
  retryDurationSeconds?: number;

  /** Whether passage-translation feature is enabled */
  @Prop({ default: false })
  translationEnabled: boolean;

  @Prop({ type: [ExamPartSchema], required: true, default: [] })
  parts: ExamPart[];

  @Prop({
    type: String,
    enum: Object.values(ExamTestStatus),
    default: ExamTestStatus.DRAFT,
  })
  status: ExamTestStatus;

  @Prop({
    type: String,
    enum: Object.values(ExamTestPurpose),
    default: ExamTestPurpose.PRACTICE,
  })
  purpose: ExamTestPurpose;

  @Prop({ trim: true })
  forecastQuarter?: string;

  @Prop({ type: [String], default: [] })
  forecastImageUrls: string[];

  /** Incremented on every published change; ties to ExamAttempt.exerciseVersion */
  @Prop({ required: true, default: 1, min: 1 })
  version: number;

  /** Incremented on every teacher authoring edit (including draft saves on PUBLISHED tests) */
  @Prop({ required: true, default: 1, min: 1 })
  editRevision: number;

  /** Working draft overlay for edits made to a PUBLISHED test prior to re-publishing */
  @Prop({ type: Object, default: undefined })
  draft?: ExamTestDraftSnapshot;

  /** Immutable snapshots of prior published versions keyed by version number */
  @Prop({ type: [Object], default: [] })
  versionSnapshots?: ExamTestVersionSnapshot[];

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop()
  publishedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ExamTestSchema = SchemaFactory.createForClass(ExamTest);

ExamTestSchema.index({ createdBy: 1, status: 1 });
ExamTestSchema.index({ skill: 1, status: 1 });
ExamTestSchema.index({ allowedModes: 1, status: 1 });
ExamTestSchema.index({ difficulty: 1, status: 1 });
ExamTestSchema.index({ purpose: 1, status: 1 });
ExamTestSchema.index({ 'parts._id': 1 });
