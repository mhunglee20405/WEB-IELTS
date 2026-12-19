import { IsOptional, IsInt, Min, Max, IsEnum, IsIn, IsString, IsMongoId } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { TranslationSubmissionStatus } from 'src/database/schemas/enums';

export class TranslationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ enum: TranslationSubmissionStatus })
  @IsOptional()
  @IsEnum(TranslationSubmissionStatus)
  status?: TranslationSubmissionStatus;
}

export class TranslationTeacherQueueQueryDto {
  @ApiPropertyOptional({ description: 'Filter by review status (submitted, needs_revision, draft, reviewed, approved)' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ enum: ['pending', 'reviewed'], description: 'Server-side tab filter: pending or graded/reviewed (including NEEDS_REVISION)' })
  @IsOptional()
  @IsIn(['pending', 'reviewed'])
  queueTab?: 'pending' | 'reviewed';

  @ApiPropertyOptional({ description: 'Filter by Course ObjectId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;

  @ApiPropertyOptional({ description: 'Filter by Assignment ObjectId' })
  @IsOptional()
  @IsMongoId()
  assignmentId?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;
}

