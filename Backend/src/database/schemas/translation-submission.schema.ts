import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { TranslationSubmissionStatus, TranslationVerdict } from './enums';

export { TranslationVerdict };

export interface TranslationSegmentRecord {
  key: string;
  sourceHtml: string;
  translatedText: string;
  sampleHtml?: string;
  status: 'DRAFT' | 'SUBMITTED';
  submittedAt?: Date | string;
  submittedDatesVn?: string[];
}

@Schema({ _id: false })
export class TranslationSegmentSubdoc {
  @Prop({ required: true })
  key: string;

  @Prop({ default: '' })
  sourceHtml: string;

  @Prop({ default: '' })
  translatedText: string;

  @Prop({ required: false })
  sampleHtml?: string;

  @Prop({ type: String, enum: ['DRAFT', 'SUBMITTED'], default: 'DRAFT' })
  status: 'DRAFT' | 'SUBMITTED';

  @Prop({ required: false })
  submittedAt?: Date;

  @Prop({ type: [String], default: [] })
  submittedDatesVn?: string[];
}

export const TranslationSegmentSubdocSchema = SchemaFactory.createForClass(
  TranslationSegmentSubdoc,
);

export type TranslationSubmissionDocument = TranslationSubmission & Document;

@Schema({ timestamps: true, collection: 'translation_submissions' })
export class TranslationSubmission {
  @Prop({ type: Types.ObjectId, ref: 'StudentAssignment', required: false })
  studentAssignmentId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Assignment', required: false })
  assignmentId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest', required: false })
  testId?: Types.ObjectId;

  @Prop({ type: String, required: false })
  passageId?: string;

  @Prop({ type: Number, required: false })
  exerciseVersion?: number;

  @Prop({ type: Types.ObjectId, ref: 'ExamAttempt', required: false })
  examAttemptId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamAttempt', required: false })
  sourceAttemptId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ required: true })
  translatedText: string;

  @Prop({ type: [TranslationSegmentSubdocSchema], default: [] })
  segments?: TranslationSegmentRecord[];

  @Prop({
    type: String,
    enum: Object.values(TranslationSubmissionStatus),
    default: TranslationSubmissionStatus.DRAFT,
  })
  status: TranslationSubmissionStatus;

  @Prop({ type: Boolean, default: false })
  dailyPending?: boolean;

  @Prop({
    type: String,
    enum: Object.values(TranslationVerdict),
    required: false,
  })
  verdict?: TranslationVerdict;

  @Prop()
  submittedAt?: Date;

  @Prop({ type: [String], default: [] })
  submittedDatesVn?: string[];

  @Prop({ type: Types.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;

  @Prop()
  teacherComment?: string;

  @Prop()
  reviewedAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export const TranslationSubmissionSchema = SchemaFactory.createForClass(TranslationSubmission);
// Covers both legacy single-passage assignment translations (passageId omitted -> (saId, null))
// and multi-passage assignment translations ((saId, passageId)), while excluding standalone
// reading translations where studentAssignmentId is omitted.
TranslationSubmissionSchema.index(
  { studentAssignmentId: 1, passageId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      studentAssignmentId: { $type: 'objectId' },
    },
  },
);
TranslationSubmissionSchema.index(
  { studentId: 1, testId: 1, passageId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      testId: { $type: 'objectId' },
      passageId: { $type: 'string' },
    },
  },
);
TranslationSubmissionSchema.index({ studentId: 1, status: 1 });
TranslationSubmissionSchema.index({ assignmentId: 1, submittedAt: -1 });
TranslationSubmissionSchema.index({ testId: 1, status: 1, submittedAt: -1 });

