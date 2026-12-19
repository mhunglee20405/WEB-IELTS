import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MockExamMilestoneType } from 'src/database/schemas/enums';

export class CreateMockExamSessionDto {
  @ApiProperty({ example: 'Thi thử định kỳ tháng 12' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ description: 'Course ObjectId (omit for platform-wide session)' })
  @IsOptional()
  @IsMongoId()
  courseId?: string | null;

  @ApiProperty({ enum: MockExamMilestoneType, default: MockExamMilestoneType.PERIODIC })
  @IsEnum(MockExamMilestoneType)
  milestoneType: MockExamMilestoneType;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  milestoneOrder?: number;

  @ApiProperty({ description: 'Listening ExamTest ObjectId' })
  @IsMongoId()
  listeningTestId: string;

  @ApiProperty({ description: 'Reading ExamTest ObjectId' })
  @IsMongoId()
  readingTestId: string;

  @ApiPropertyOptional({ example: 1800, default: 1800 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  listeningDurationSeconds?: number;

  @ApiPropertyOptional({ example: 3600, default: 3600 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  readingDurationSeconds?: number;

  @ApiPropertyOptional({ description: 'ISO timestamp when exam opens (omit/null = always open)' })
  @IsOptional()
  @IsDateString()
  opensAt?: string | null;

  @ApiPropertyOptional({ description: 'ISO timestamp when exam closes' })
  @IsOptional()
  @IsDateString()
  closesAt?: string | null;

  @ApiPropertyOptional({
    description: 'ISO timestamp when answers universally unlock for all students',
  })
  @IsOptional()
  @IsDateString()
  answersUnlockAt?: string | null;

  @ApiPropertyOptional({
    description: 'Require completing course/platform PLACEMENT mock before starting',
  })
  @IsOptional()
  @IsBoolean()
  requiresPlacement?: boolean;
}

export class TeacherMockExamsQueryDto {
  @ApiPropertyOptional({ description: 'Filter by courseId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;
}
