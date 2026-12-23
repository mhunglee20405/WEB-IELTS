import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type StudentProfileDocument = StudentProfile & Document;

const IELTS_HALF_BAND_VALIDATOR = {
  validator: (v: number | null | undefined) =>
    v === undefined ||
    v === null ||
    (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9 && Number.isInteger(v * 2)),
  message: '{PATH} must be a valid IELTS band between 0 and 9 in 0.5 increments',
};

@Schema({ timestamps: true, collection: 'student_profiles' })
export class StudentProfile {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR })
  entryBand?: number;

  @Prop({ type: Types.ObjectId, ref: 'MockExamSession' })
  entryBandSessionId?: Types.ObjectId;

  @Prop({ min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR })
  currentBand?: number;

  @Prop({ min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR })
  targetBand?: number;

  /** Cached penalty points — NOT authoritative. Sum of penalty_transactions is source of truth. */
  @Prop({ default: 0 })
  penaltyPointsCache: number;

  // Serialize goal waivers and charges even when neither has yet created a ledger entry.
  @Prop({ type: Number, default: 0 })
  penaltyRevision?: number;

  @Prop({ type: Number, default: 0, min: 0 })
  totalStudySeconds: number;

  @Prop({ type: Date })
  lastStudyHeartbeatAt?: Date;

  @Prop({ type: Object })
  metadata?: Record<string, unknown>;

  createdAt?: Date;
  updatedAt?: Date;
}

export const StudentProfileSchema = SchemaFactory.createForClass(StudentProfile);
StudentProfileSchema.index({ userId: 1 }, { unique: true });