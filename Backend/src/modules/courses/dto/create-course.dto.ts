import {
  IsString,
  IsEnum,
  IsOptional,
  IsNumber,
  IsInt,
  IsArray,
  IsUrl,
  ValidateNested,
  Matches,
  Min,
  Max,
  IsDateString,
  IsMongoId,
  MinLength,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CourseStatus, CourseType } from 'src/database/schemas/enums';
import { Transform, Type } from 'class-transformer';
import { IsIeltsBand } from 'src/common/validators/ielts-band.validator';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class WeeklyScheduleSlotDto {
  @ApiProperty({ example: 1, description: '0 = Sunday, 1 = Monday, ..., 6 = Saturday' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek: number;

  @ApiProperty({ example: '19:30' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'startTimeHm must match HH:mm' })
  startTimeHm: string;

  @ApiProperty({ example: '21:00' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'endTimeHm must match HH:mm' })
  endTimeHm: string;

  @ApiPropertyOptional({ example: 'Reading & Listening Live' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  meetUrl?: string;
}

export class CreateCourseDto {
  @ApiProperty({ example: 'IELTS-B1-2026-01' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  code: string;

  @ApiProperty({ example: 'IELTS Foundation — Band 5→6' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ example: 5, description: 'Starting IELTS band (0–9, 0.5 step)' })
  @IsNumber()
  @Min(0)
  @Max(9)
  @IsIeltsBand()
  startBand: number;

  @ApiProperty({ example: 6.5, description: 'Target IELTS band (0–9, 0.5 step)' })
  @IsNumber()
  @Min(0)
  @Max(9)
  @IsIeltsBand()
  targetBand: number;

  @ApiPropertyOptional({ enum: CourseType })
  @IsOptional()
  type?: CourseType;

  @ApiPropertyOptional({ example: 'group' })
  @IsOptional()
  @IsString()
  courseType?: string;

  @ApiPropertyOptional({ description: 'Teacher user ID (ObjectId) — defaults to actor for Teachers' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  teacherId?: string;

  @ApiPropertyOptional({ example: '2026-01-15T00:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  startAt?: string;

  @ApiPropertyOptional({ example: '2026-01-15' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-06-30T00:00:00.000Z' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  endAt?: string;

  @ApiPropertyOptional({ example: '2026-06-30' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ example: 'Asia/Ho_Chi_Minh' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiPropertyOptional({ enum: CourseStatus })
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().toLowerCase() : undefined,
  )
  @IsOptional()
  @IsEnum(CourseStatus)
  status?: CourseStatus;

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  defaultMeetUrl?: string;

  @ApiPropertyOptional({ type: [WeeklyScheduleSlotDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WeeklyScheduleSlotDto)
  weeklySchedule?: WeeklyScheduleSlotDto[];
}
