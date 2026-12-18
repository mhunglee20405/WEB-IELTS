import {
  IsString,
  IsEnum,
  IsOptional,
  IsNumber,
  IsArray,
  IsUrl,
  ValidateNested,
  Min,
  Max,
  IsDateString,
  IsMongoId,
  MinLength,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { CourseStatus, CourseType } from 'src/database/schemas/enums';
import { IsIeltsBand } from 'src/common/validators/ielts-band.validator';
import { WeeklyScheduleSlotDto } from './create-course.dto';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyDateToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? (value.trim() === '' ? null : value.trim()) : value;

export class UpdateCourseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 9 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(9)
  @IsIeltsBand()
  startBand?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 9 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(9)
  @IsIeltsBand()
  targetBand?: number;

  @ApiPropertyOptional({ enum: CourseType })
  @IsOptional()
  type?: CourseType;

  @ApiPropertyOptional({ example: 'group' })
  @IsOptional()
  @IsString()
  courseType?: string;

  @ApiPropertyOptional()
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsMongoId()
  teacherId?: string;

  @ApiPropertyOptional({ nullable: true })
  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  startAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  startDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  endAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  endDate?: string | null;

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

  @ApiPropertyOptional({ example: 'https://meet.google.com/abc-defg-hij', nullable: true })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  defaultMeetUrl?: string | null;

  @ApiPropertyOptional({ type: [WeeklyScheduleSlotDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WeeklyScheduleSlotDto)
  weeklySchedule?: WeeklyScheduleSlotDto[];
}
