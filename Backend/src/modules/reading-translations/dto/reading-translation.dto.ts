import {
  IsString,
  IsOptional,
  IsMongoId,
  IsNumber,
  Min,
  Max,
  IsEnum,
  IsIn,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  TranslationSubmissionStatus,
  TranslationVerdict,
} from 'src/database/schemas/enums';

export class TranslationSegmentInputDto {
  @ApiProperty({ example: 'A' })
  @IsString()
  key: string;

  @ApiProperty({ example: 'Bản dịch tiếng Việt của đoạn A...' })
  @IsString()
  translatedText: string;
}

export class TranslationEligibilityQueryDto {
  @ApiProperty({ description: 'ExamTest ObjectId' })
  @IsMongoId()
  testId: string;

  @ApiPropertyOptional({ description: 'Optional StudentAssignment ObjectId' })
  @IsOptional()
  @IsMongoId()
  studentAssignmentId?: string;
}

export class SaveTranslationDraftDto {
  @ApiPropertyOptional({ description: 'ExamTest ObjectId' })
  @IsOptional()
  @IsMongoId()
  testId?: string;

  @ApiPropertyOptional({ description: 'Optional StudentAssignment ObjectId' })
  @IsOptional()
  @IsMongoId()
  studentAssignmentId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  exerciseVersion?: number;

  @ApiPropertyOptional({ example: 'Bản dịch tiếng Việt của bài đọc...' })
  @IsOptional()
  @IsString()
  textVi?: string;

  @ApiPropertyOptional({ example: 'B' })
  @IsOptional()
  @IsString()
  segmentKey?: string;

  @ApiPropertyOptional({ type: [TranslationSegmentInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TranslationSegmentInputDto)
  segments?: TranslationSegmentInputDto[];

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  revision?: number;
}

export class SubmitReadingTranslationDto {
  @ApiPropertyOptional({ description: 'ExamTest ObjectId' })
  @IsOptional()
  @IsMongoId()
  testId?: string;

  @ApiPropertyOptional({ description: 'Optional StudentAssignment ObjectId' })
  @IsOptional()
  @IsMongoId()
  studentAssignmentId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  exerciseVersion?: number;

  @ApiPropertyOptional({ example: 'Bản dịch tiếng Việt hoàn chỉnh...' })
  @IsOptional()
  @IsString()
  textVi?: string;

  @ApiPropertyOptional({ example: 'B' })
  @IsOptional()
  @IsString()
  segmentKey?: string;

  @ApiPropertyOptional({ type: [TranslationSegmentInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TranslationSegmentInputDto)
  segments?: TranslationSegmentInputDto[];

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsNumber()
  revision?: number;
}

export class ReviewReadingTranslationDto {
  @ApiPropertyOptional({ example: 'Bản dịch rất tốt, văn phong tự nhiên và chính xác thuật ngữ.' })
  @IsOptional()
  @IsString()
  teacherComment?: string;

  @ApiPropertyOptional({ example: 'Nhận xét chi tiết cho học viên...' })
  @IsOptional()
  @IsString()
  feedback?: string;

  @ApiPropertyOptional({ example: 'REVIEWED', enum: ['REVIEWED', 'NEEDS_REVISION', 'approved', 'needs_revision'] })
  @IsOptional()
  @IsString()
  decision?: string;

  @ApiPropertyOptional({ example: 'APPROVED', enum: Object.values(TranslationVerdict) })
  @IsOptional()
  @IsEnum(TranslationVerdict)
  verdict?: TranslationVerdict;
}

export class TeacherTranslationQueryDto {
  @ApiPropertyOptional({ description: 'Filter by Course ObjectId' })
  @IsOptional()
  @IsMongoId()
  courseId?: string;

  @ApiPropertyOptional({ description: 'Filter by ExamTest ObjectId' })
  @IsOptional()
  @IsMongoId()
  testId?: string;

  @ApiPropertyOptional({ enum: TranslationSubmissionStatus })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsEnum(TranslationSubmissionStatus)
  status?: TranslationSubmissionStatus;

  @ApiPropertyOptional({ enum: ['pending', 'reviewed'], description: 'Server-side tab filter: pending or graded/reviewed (including NEEDS_REVISION)' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsIn(['pending', 'reviewed'])
  queueTab?: 'pending' | 'reviewed';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

