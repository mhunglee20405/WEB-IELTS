import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type PenaltyTransactionDocument = PenaltyTransaction & Document;

@Schema({ timestamps: true, collection: 'penalty_transactions' })
export class PenaltyTransaction {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'StudentAssignment', required: false, index: true })
  studentAssignmentId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'DailyGoal', required: false, index: true })
  dailyGoalId?: Types.ObjectId;

  @Prop({ type: String, trim: true, required: false })
  targetDateVn?: string;

  /** +1 for penalty, -1 for reversal */
  @Prop({ required: true })
  deltaPoints: number;

  @Prop({ required: true })
  reason: string;

  /** Idempotency key to prevent duplicate penalty transactions */
  @Prop({ required: true })
  idempotencyKey: string;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  actorId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'PenaltyTransaction' })
  reversedTransactionId?: Types.ObjectId;

  @Prop({ default: false, index: true })
  isReversed: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  reversedBy?: Types.ObjectId;

  @Prop()
  reversedAt?: Date;

  @Prop()
  reversalReason?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const PenaltyTransactionSchema = SchemaFactory.createForClass(PenaltyTransaction);
PenaltyTransactionSchema.index({ idempotencyKey: 1 }, { unique: true });
PenaltyTransactionSchema.index({ reversedTransactionId: 1 }, { unique: true, sparse: true });
PenaltyTransactionSchema.index({ studentId: 1, createdAt: -1 });

