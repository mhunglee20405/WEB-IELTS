import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type SystemSettingsDocument = SystemSettings & Document;

@Schema({ timestamps: true, collection: 'system_settings' })
export class SystemSettings {
  @Prop({ required: true, unique: true, default: 'academic_policy' })
  key: string;

  @Prop({ default: '06:00', trim: true })
  dailyOpenTimeHm: string;

  @Prop({ default: 24, min: 1, max: 168 })
  dailyWindowHours: number;

  @Prop({ default: 70, min: 1, max: 100 })
  passScorePercent: number;

  @Prop({ default: 3, min: 0, max: 20 })
  maxExtensionsPerMonth: number;

  @Prop({ default: 1, min: 0, max: 10 })
  overduePenaltyPoints: number;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  updatedBy?: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export const SystemSettingsSchema = SchemaFactory.createForClass(SystemSettings);
