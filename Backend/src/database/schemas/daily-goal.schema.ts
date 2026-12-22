import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { DailyGoalStatus, DailyGoalType } from './enums';

export type DailyGoalDocument = DailyGoal & Document;

@Schema({ timestamps: true, collection: 'daily_goals' })
export class DailyGoal {
  @Prop({ type: Types.ObjectId, ref: 'Course', required: true })
  courseId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  assignedBy: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(DailyGoalType),
    required: true,
  })
  type: DailyGoalType;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop({ type: Types.ObjectId, ref: 'DictationExercise', required: false })
  dictationExerciseId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ExamTest', required: false })
  examTestId?: Types.ObjectId;

  @Prop({ type: String, trim: true, required: false })
  passageId?: string;

  // Snapshot of enrolled students who passed the assigned Reading passage.
  @Prop({ type: [Types.ObjectId], default: undefined })
  eligibleStudentIds?: Types.ObjectId[];

  @Prop({ required: true, min: 1, default: 1 })
  dailyTargetCount: number;

  @Prop({ required: true, trim: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  startDateVn: string;

  @Prop({ required: true, trim: true, match: /^\d{4}-\d{2}-\d{2}$/ })
  endDateVn: string;

  @Prop({ default: false })
  untilFinished?: boolean;

  @Prop({ type: Boolean, default: true })
  penaltyOnMiss: boolean;

  @Prop({
    type: String,
    enum: Object.values(DailyGoalStatus),
    default: DailyGoalStatus.ACTIVE,
  })
  status: DailyGoalStatus;

  createdAt?: Date;
  updatedAt?: Date;
}

export const DailyGoalSchema = SchemaFactory.createForClass(DailyGoal);
DailyGoalSchema.index({ courseId: 1, status: 1, startDateVn: 1, endDateVn: 1 });
DailyGoalSchema.index({ status: 1, penaltyOnMiss: 1, endDateVn: 1 });
DailyGoalSchema.index({ assignedBy: 1, createdAt: -1 });
