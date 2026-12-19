import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { MockExamPhase } from './enums';

export type MockExamParticipationDocument = MockExamParticipation & Document;

@Schema({ timestamps: true, collection: 'mock_exam_participations' })
export class MockExamParticipation {
  @Prop({ type: Types.ObjectId, ref: 'MockExamSession', required: true })
  sessionId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamAttempt', default: null })
  listeningAttemptId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'ExamAttempt', default: null })
  readingAttemptId?: Types.ObjectId | null;

  @Prop({
    type: String,
    enum: Object.values(MockExamPhase),
    required: true,
    default: MockExamPhase.LISTENING,
  })
  phase: MockExamPhase;

  @Prop({ type: Date, required: true })
  startedAt: Date;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ type: Number, min: 0 })
  listeningCorrectCount?: number;

  @Prop({ type: Number, min: 0 })
  readingCorrectCount?: number;

  @Prop({ type: Number, min: 0 })
  listeningTotalQuestions?: number;

  @Prop({ type: Number, min: 0 })
  readingTotalQuestions?: number;

  @Prop({ type: Number, min: 0, max: 9 })
  listeningBand?: number;

  @Prop({ type: Number, min: 0, max: 9 })
  readingBand?: number;

  @Prop({ type: Number, min: 0, max: 9 })
  overallBand?: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export const MockExamParticipationSchema = SchemaFactory.createForClass(MockExamParticipation);

MockExamParticipationSchema.index({ sessionId: 1, studentId: 1 }, { unique: true });
MockExamParticipationSchema.index({ studentId: 1, startedAt: -1 });
MockExamParticipationSchema.index({ listeningAttemptId: 1 });
MockExamParticipationSchema.index({ readingAttemptId: 1 });
