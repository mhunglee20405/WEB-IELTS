import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { DailyGoalStatus, DailyGoalType } from 'src/database/schemas/enums';
import { IsValidVnDate } from 'src/common/decorators/is-valid-vn-date.decorator';

export class CreateDailyGoalDto {
  @ApiProperty({ description: 'Course ObjectId' })
  @IsMongoId()
  courseId: string;

  @ApiProperty({ enum: DailyGoalType })
  @IsEnum(DailyGoalType)
  type: DailyGoalType;

  @ApiProperty({ example: 'Chép chính tả 5 câu mỗi ngày' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ description: 'DictationExercise ObjectId (required for DICTATION)' })
  @IsOptional()
  @IsMongoId()
  dictationExerciseId?: string;

  @ApiPropertyOptional({ description: 'ExamTest ObjectId (required for RETRANSLATION)' })
  @IsOptional()
  @IsMongoId()
  examTestId?: string;

  @ApiPropertyOptional({ description: 'Passage/Part id within ExamTest' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  passageId?: string;

  @ApiProperty({ example: 5, minimum: 1, maximum: 200 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  dailyTargetCount: number;

  @ApiProperty({ example: '2026-12-20' })
  @IsValidVnDate({ message: 'startDateVn must be a valid calendar date (YYYY-MM-DD)' })
  startDateVn: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsValidVnDate({ message: 'endDateVn must be a valid calendar date (YYYY-MM-DD)' })
  endDateVn: string;

  @IsOptional()
  @IsBoolean()
  untilFinished?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  penaltyOnMiss?: boolean;

  @ApiPropertyOptional({ enum: DailyGoalStatus, default: DailyGoalStatus.ACTIVE })
  @IsOptional()
  @IsEnum(DailyGoalStatus)
  status?: DailyGoalStatus;
}

export class UpdateDailyGoalDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ description: 'DictationExercise ObjectId' })
  @IsOptional()
  @IsMongoId()
  dictationExerciseId?: string;

  @ApiPropertyOptional({ description: 'ExamTest ObjectId' })
  @IsOptional()
  @IsMongoId()
  examTestId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  passageId?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  dailyTargetCount?: number;

  @ApiPropertyOptional({ example: '2026-12-20' })
  @IsOptional()
  @IsValidVnDate({ message: 'startDateVn must be a valid calendar date (YYYY-MM-DD)' })
  startDateVn?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsValidVnDate({ message: 'endDateVn must be a valid calendar date (YYYY-MM-DD)' })
  endDateVn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  penaltyOnMiss?: boolean;

  @ApiPropertyOptional({ enum: DailyGoalStatus })
  @IsOptional()
  @IsEnum(DailyGoalStatus)
  status?: DailyGoalStatus;
}

export class TeacherDailyGoalQueryDto {
  @ApiPropertyOptional({ description: 'Filter by Course ObjectId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;

  @ApiPropertyOptional({ enum: DailyGoalStatus })
  @IsOptional()
  @IsEnum(DailyGoalStatus)
  status?: DailyGoalStatus;
}
