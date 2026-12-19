import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { MockExamMilestoneType, MockExamSessionStatus } from './enums';

export type MockExamSessionDocument = MockExamSession & Document;

@Schema({ timestamps: true, collection: 'mock_exam_sessions' })
export class MockExamSession {
  @Prop({ required: true, trim: true })
  title: string;

  /** Optional course scope; null/undefined means platform-wide (e.g. Placement test) */
  @Prop({ type: Types.ObjectId, ref: 'Course', default: null })
  courseId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(MockExamMilestoneType),
    required: true,
    default: MockExamMilestoneType.PERIODIC,
  })
  milestoneType: MockExamMilestoneType;

  @Prop({ type: Number, required: true, default: 1, min: 0 })
  milestoneOrder: number;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest', required: true })
  listeningTestId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest', required: true })
  readingTestId: Types.ObjectId;

  @Prop({ type: Number, required: true, default: 1800, min: 60 })
  listeningDurationSeconds: number;

  @Prop({ type: Number, required: true, default: 3600, min: 60 })
  readingDurationSeconds: number;

  /** Null/undefined means always open (e.g. PLACEMENT Test đầu vào) */
  @Prop({ type: Date, default: null })
  opensAt?: Date | null;

  @Prop({ type: Date, default: null })
  closesAt?: Date | null;

  /** Universal answer review unlock time; locks even high-band attempts before this timestamp */
  @Prop({ type: Date, default: null })
  answersUnlockAt?: Date | null;

  @Prop({ type: Boolean, required: true, default: true })
  requiresPlacement: boolean;

  @Prop({
    type: String,
    enum: Object.values(MockExamSessionStatus),
    required: true,
    default: MockExamSessionStatus.SCHEDULED,
  })
  status: MockExamSessionStatus;

  createdAt?: Date;
  updatedAt?: Date;
}

export const MockExamSessionSchema = SchemaFactory.createForClass(MockExamSession);

MockExamSessionSchema.index({ courseId: 1, milestoneOrder: 1 });
MockExamSessionSchema.index({ status: 1, opensAt: 1 });
MockExamSessionSchema.index({ createdBy: 1, createdAt: -1 });
MockExamSessionSchema.index({ listeningTestId: 1 });
MockExamSessionSchema.index({ readingTestId: 1 });
