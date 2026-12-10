import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { CourseStatus, CourseType } from './enums';

export type CourseDocument = Course & Document;

@Schema({ _id: false })
export class CourseWeeklySlot {
  @Prop({ required: true, min: 0, max: 6 })
  dayOfWeek: number;

  @Prop({ required: true, trim: true })
  startTimeHm: string;

  @Prop({ required: true, trim: true })
  endTimeHm: string;

  @Prop({ trim: true })
  title?: string;

  @Prop({ trim: true })
  meetUrl?: string;
}

export const CourseWeeklySlotSchema = SchemaFactory.createForClass(CourseWeeklySlot);

const IELTS_HALF_BAND_VALIDATOR = {
  validator: (v: number | null | undefined) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9 && Number.isInteger(v * 2),
  message: '{PATH} must be a valid IELTS band between 0 and 9 in 0.5 increments',
};

@Schema({ timestamps: true, collection: 'courses' })
export class Course {
  @Prop({ required: true, uppercase: true, trim: true })
  code: string;

  @Prop({ required: true, trim: true })
  title: string;

  @Prop()
  description?: string;

  @Prop({ required: true, min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR })
  startBand: number;

  @Prop({ required: true, min: 0, max: 9, validate: IELTS_HALF_BAND_VALIDATOR })
  targetBand: number;

  @Prop({
    type: String,
    enum: Object.values(CourseType),
    required: true,
  })
  type: CourseType;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  teacherId: Types.ObjectId;

  @Prop()
  startAt?: Date;

  @Prop()
  endAt?: Date;

  @Prop({ trim: true })
  defaultMeetUrl?: string;

  @Prop({ type: [CourseWeeklySlotSchema], default: [] })
  weeklySchedule?: CourseWeeklySlot[];

  @Prop({ type: [String], default: [] })
  deletedScheduleSlotKeys?: string[];

  @Prop({
    type: String,
    enum: Object.values(CourseStatus),
    default: CourseStatus.ACTIVE,
  })
  status: CourseStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export const CourseSchema = SchemaFactory.createForClass(Course);
CourseSchema.index({ code: 1 }, { unique: true });
CourseSchema.index({ teacherId: 1, status: 1 });
CourseSchema.index({ status: 1 });

