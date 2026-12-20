import { createHash } from 'node:crypto';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { AssignmentStatus, ExerciseType } from './enums';
import { Question } from './exercise.schema';

export interface ExerciseSnapshot {
  title: string;
  type: ExerciseType;
  passage?: string;
  audioAssets?: { objectKey: string; url?: string; durationSeconds?: number }[];
  questions: Question[];
  passScore: number;
  version: number;
}

export type AssignmentDocument = Assignment & Document;

@Schema({ timestamps: true, collection: 'assignments' })
export class Assignment {
  @Prop({ type: Types.ObjectId, ref: 'Course', required: true })
  courseId: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: 'Exercise',
    required: function (this: Assignment) {
      return !this.examTestId;
    },
  })
  exerciseId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest', required: false })
  examTestId?: Types.ObjectId;

  /** Snapshot of exercise version at assignment creation */
  @Prop({ required: true, min: 1 })
  exerciseVersion: number;

  /** Immutable exercise snapshot stored at assignment creation for deterministic grading */
  @Prop({ type: Object, select: false })
  exerciseSnapshot?: ExerciseSnapshot;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  assignedBy: Types.ObjectId;

  @Prop({ trim: true })
  title?: string;

  @Prop({ required: true })
  openAt: Date;

  @Prop({ required: true })
  deadlineAt: Date;

  @Prop({ default: false })
  allowRetake: boolean;

  @Prop({ default: false })
  strictExamMode?: boolean;

  @Prop({ min: 1 })
  maxAttempts?: number;

  @Prop({ type: String, enum: ['PART', 'FULL'], default: 'FULL' })
  requiredScope?: string;

  @Prop({ type: String })
  requiredPartId?: string;

  @Prop({ type: [String], default: ['PART', 'FULL'] })
  allowedModes?: string[];

  @Prop({ type: Number })
  durationSecondsOverride?: number;

  @Prop({ type: String })
  assignedDate?: string;

  @Prop({ type: [String], default: [] })
  selectedQuestionGroupIds?: string[];

  @Prop({ type: Array, default: [] })
  customQuestionGroups?: any[];

  @Prop({ type: Number, min: 0, max: 100, default: 70 })
  targetScorePercent?: number;

  @Prop({ type: String })
  idempotencyKey?: string;

  @Prop({ type: String })
  requestHash?: string;

  @Prop({ type: String })
  deliveryKey?: string;

  @Prop({
    type: String,
    enum: Object.values(AssignmentStatus),
    default: AssignmentStatus.DRAFT,
  })
  status: AssignmentStatus;

  createdAt?: Date;
  updatedAt?: Date;
}

export function assignmentHash(input: unknown): string {
  return createHash('sha256').update(JSON.stringify(input, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  )).digest('hex');
}

// Only currently assignable copies compete for the same delivery slot.
export function deliveryKey(a: Assignment): string | undefined {
  if ([AssignmentStatus.CLOSED, AssignmentStatus.ARCHIVED].includes(a.status)) return undefined;
  return assignmentHash({
    course: a.courseId, exercise: a.exerciseId, open: a.openAt, deadline: a.deadlineAt,
    scope: a.requiredScope, part: a.requiredPartId ?? null, title: a.title,
    groups: [...(a.selectedQuestionGroupIds ?? [])].sort(), custom: a.customQuestionGroups ?? [],
    modes: [...(a.allowedModes ?? [])].sort(), duration: a.durationSecondsOverride,
    maxAttempts: a.maxAttempts, retake: a.allowRetake, strict: a.strictExamMode,
    target: a.targetScorePercent, draft: a.status === AssignmentStatus.DRAFT,
  });
}

export const AssignmentSchema = SchemaFactory.createForClass(Assignment);
AssignmentSchema.pre('validate', function () {
  // Existing duplicate records must stay editable until they are reconciled.
  if (this.isNew || this.deliveryKey || this.isModified('status')) this.deliveryKey = deliveryKey(this);
});
AssignmentSchema.index({ deliveryKey: 1 }, {
  unique: true, partialFilterExpression: { deliveryKey: { $type: 'string' } },
});
AssignmentSchema.index({ courseId: 1, status: 1 });
AssignmentSchema.index({ deadlineAt: 1, status: 1 });
AssignmentSchema.index({ status: 1 });
AssignmentSchema.index(
  { assignedBy: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
AssignmentSchema.index({ courseId: 1, exerciseId: 1, openAt: 1 });

