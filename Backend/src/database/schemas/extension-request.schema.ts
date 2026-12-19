import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { ExtensionApprovalMode, ExtensionRequestStatus } from './enums';

export type ExtensionRequestDocument = ExtensionRequest & Document;

@Schema({ timestamps: true, collection: 'extension_requests' })
export class ExtensionRequest {
  @Prop({ type: Types.ObjectId, ref: 'StudentAssignment', required: false })
  studentAssignmentId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'DailyGoal', required: false })
  dailyGoalId?: Types.ObjectId;

  @Prop({ type: String, trim: true, required: false })
  batchGroupId?: string;

  @Prop({ type: String, trim: true, required: false })
  targetDateVn?: string;

  @Prop({
    type: String,
    enum: Object.values(ExtensionApprovalMode),
    default: ExtensionApprovalMode.AUTO_QUOTA,
  })
  approvalMode: ExtensionApprovalMode;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  studentId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Course', required: true })
  courseId: Types.ObjectId;

  @Prop({ required: false, default: '' })
  reason: string;

  @Prop({ required: true })
  requestedDeadlineAt: Date;

  @Prop()
  grantedDeadlineAt?: Date;

  @Prop({
    type: String,
    enum: Object.values(ExtensionRequestStatus),
    default: ExtensionRequestStatus.PENDING,
    index: true,
  })
  status: ExtensionRequestStatus;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;

  @Prop()
  reviewedAt?: Date;

  @Prop()
  reviewNote?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ExtensionRequestSchema = SchemaFactory.createForClass(ExtensionRequest);
// Index to count requests per month per student
ExtensionRequestSchema.index({ studentId: 1, createdAt: 1 });
ExtensionRequestSchema.index({ courseId: 1, status: 1 });
ExtensionRequestSchema.index({ batchGroupId: 1, status: 1 });
ExtensionRequestSchema.index({ studentId: 1, dailyGoalId: 1, targetDateVn: 1, status: 1 });
// Partial unique index: prevent multiple PENDING for same studentAssignment while ignoring DailyGoal-only rows
ExtensionRequestSchema.index(
  { studentAssignmentId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: ExtensionRequestStatus.PENDING,
      studentAssignmentId: { $type: 'objectId' },
    },
    name: 'unique_pending_per_student_assignment',
  },
);

